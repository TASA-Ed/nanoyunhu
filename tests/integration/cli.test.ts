import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { createServer as createTcpServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { PUser, PWss } from "@nanoyunhu/yunhu-protobuf-typeproto";
import { rolldown } from "rolldown";
import { describe, expect, it, vi } from "vitest";
import { WebSocketServer, type WebSocket } from "ws";
import type { AppConfig } from "#/types.ts";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const USER_ID = "cli-user";
const ACCOUNT_TOKEN = "cli-account-token";
const ACCESS_TOKEN = "cli-satori-token";

async function listen(server: Server): Promise<number> {
	const listening = once(server, "listening");
	server.listen(0, "127.0.0.1");
	await listening;
	return (server.address() as AddressInfo).port;
}

async function unusedPort(): Promise<number> {
	const server = createTcpServer();
	const listening = once(server, "listening");
	server.listen(0, "127.0.0.1");
	await listening;
	const port = (server.address() as AddressInfo).port;
	await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
	return port;
}

async function stopChild(child: ChildProcess): Promise<void> {
	if (child.exitCode !== null || child.signalCode !== null) return;
	const exited = once(child, "exit");
	child.kill();
	await exited;
}

describe("CLI application integration", () => {
	it("starts from a workdir, serves Satori routes, and delivers a WSS push to plugin hooks", async () => {
		const directory = await mkdtemp(join(tmpdir(), "nanoyunhu-cli-"));
		const workdir = join(directory, "workdir");
		const hooks: unknown[] = [];
		const logins: unknown[] = [];
		const requests: { url: string | undefined; token: string | string[] | undefined }[] = [];
		let child: ChildProcess | undefined;
		let output = "";
		let socket: WebSocket | undefined;
		const upstream = createServer((request, response): void => {
			requests.push({ url: request.url, token: request.headers.token });
			if (request.url === "/v1/user/info") {
				response.writeHead(200, { "content-type": "application/octet-stream" });
				response.end(
					PUser.UserInfoResponse.encode({ header: { code: 1 }, user: { userId: USER_ID, nickname: "CLI User" } })
				);
			} else if (request.url === `/v1/user/homepage?userId=${USER_ID}`) {
				response.writeHead(200, { "content-type": "application/json" });
				response.end(
					JSON.stringify({
						code: 1,
						data: { user: { userId: USER_ID, nickname: "CLI User", avatarUrl: "", registerTime: 1 } }
					})
				);
			} else {
				response.writeHead(404);
				response.end();
			}
		});
		const websocket = new WebSocketServer({ server: upstream, path: "/ws" });
		websocket.on("connection", (connection: WebSocket): void => {
			socket = connection;
			connection.on("message", (raw): void => {
				const message = JSON.parse(raw.toString());
				if (message.cmd === "login") logins.push(message.data);
				if (message.cmd === "heartbeat") {
					connection.send(PWss.WSMessage.encode({ header: { cmd: "heartbeat_ack" } }));
				}
			});
		});

		try {
			const upstreamPort = await listen(upstream);
			const port = await unusedPort();
			const pluginDir = join(workdir, "Nano_Yunhu", "plugins");
			await mkdir(pluginDir, { recursive: true });
			const config: AppConfig = {
				$version: 3,
				host: "127.0.0.1",
				port,
				protocol: { type: "satori", accessToken: ACCESS_TOKEN },
				account: { token: ACCOUNT_TOKEN, device: "cli-device", platform: "linux" },
				logger: { locale: "zh-CN", colorize: false },
				network: {
					httpTimeoutMs: 2000,
					websocketHeartbeatIntervalMs: 30000,
					websocketReconnectDelayMs: 1000,
					websocketHeartbeatResponseTimeoutsMs: 2000
				},
				message: { persistence: false },
				disableInternalPlugin: true
			};
			await writeFile(join(workdir, "config.json"), JSON.stringify(config));
			await writeFile(
				join(pluginDir, "probe.mjs"),
				`
export const name = "IntegrationProbe";
export const hookNameList = ["postStart", "preMessage", "postMessage"];
export function postStart({ ctx }) {
	process.send({ hook: "postStart", userId: ctx.accountData.userId });
}
export function preMessage({ ctx, event }) {
	process.send({ hook: "preMessage", userId: ctx.accountData.userId, msg: event.msg });
}
export function postMessage({ ctx, event }) {
	process.send({ hook: "postMessage", userId: ctx.accountData.userId, msg: event.msg });
}
`
			);
			// Only redirect the remote boundary; startup, plugins, routes and codecs stay real.
			const preload = join(directory, "upstream.mjs");
			await writeFile(
				preload,
				`
import { BASE_URL } from ${JSON.stringify(import.meta.resolve("@nanoyunhu/yunhu-protobuf-typeproto"))};
BASE_URL.v1 = BASE_URL.web = "http://127.0.0.1:${upstreamPort}/v1/";
BASE_URL.ws = "ws://127.0.0.1:${upstreamPort}/";
`
			);
			const entry = join(directory, "cli.mjs");
			const bundle = await rolldown({
				input: join(ROOT, "src", "index.ts"),
				platform: "node",
				external: [/^node:/],
				plugins: [
					{
						name: "resolve-external-dependencies",
						resolveId(source: string): { id: string; external: true } | null {
							if (source.startsWith(".") || source.startsWith("#") || isAbsolute(source)) return null;
							return { id: import.meta.resolve(source), external: true };
						}
					}
				]
			});
			try {
				await bundle.write({ file: entry, format: "es" });
			} finally {
				await bundle.close();
			}

			const env = { ...process.env };
			for (const key of Object.keys(env)) {
				if (/^(https?_proxy|all_proxy|node_options)$/i.test(key)) delete env[key];
			}
			child = spawn(
				process.execPath,
				["--import", pathToFileURL(preload).href, entry, "--workdir", workdir, "--nocli"],
				{
					cwd: directory,
					env,
					serialization: "advanced",
					stdio: ["ignore", "pipe", "pipe", "ipc"]
				}
			);
			child.on("message", (message: unknown): void => {
				hooks.push(message);
			});
			child.stdout!.on("data", (data: Buffer): void => {
				output += data.toString();
			});
			child.stderr!.on("data", (data: Buffer): void => {
				output += data.toString();
			});
			await vi.waitFor(
				(): void => {
					expect(child!.exitCode, output).toBeNull();
					expect(hooks).toEqual([{ hook: "postStart", userId: USER_ID }]);
					expect(logins).toEqual([
						{
							userId: USER_ID,
							token: ACCOUNT_TOKEN,
							platform: "linux",
							deviceId: "cli-device"
						}
					]);
				},
				{ timeout: 10000 }
			);

			const url = `http://127.0.0.1:${port}/satori/v1/login.get`;
			const headers = {
				"satori-platform": "nanoyunhu",
				"satori-user-id": USER_ID,
				authorization: `Bearer ${ACCESS_TOKEN}`,
				"content-type": "application/json"
			};
			const rejected = await fetch(url, {
				method: "POST",
				headers: { ...headers, authorization: "Bearer invalid" },
				body: "{}",
				signal: AbortSignal.timeout(2000)
			});
			expect(rejected.status).toBe(401);
			expect(await rejected.text()).toBe("invalid token");
			const response = await fetch(url, {
				method: "POST",
				headers,
				body: "{}",
				signal: AbortSignal.timeout(2000)
			});
			expect(response.status).toBe(200);
			expect(await response.json()).toMatchObject({
				platform: "yunhu",
				adapter: "nanoyunhu",
				status: 1,
				user: { id: USER_ID, nick: "CLI User", isBot: false },
				features: expect.arrayContaining(["login.get"])
			});
			expect(requests).toEqual([
				{ url: "/v1/user/info", token: ACCOUNT_TOKEN },
				{ url: `/v1/user/homepage?userId=${USER_ID}`, token: undefined }
			]);

			const frame = PWss.PushMessage.encode({
				header: { reqId: "cli-envelope", cmd: "push_message" },
				data: {
					value: {
						msgId: "cli-message",
						chatId: "sender-1",
						chatType: 1,
						contentType: 1,
						sender: { senderId: "sender-1", senderType: 1, senderNickname: "Sender" },
						content: { text: "hello from CLI integration" }
					}
				}
			});
			socket!.send(frame);
			const msg = expect.objectContaining({
				header: { reqId: "cli-envelope", cmd: "push_message" },
				data: expect.objectContaining({
					value: expect.objectContaining({
						msgId: "cli-message",
						chatId: "sender-1",
						chatType: 1,
						contentType: 1,
						sender: expect.objectContaining({ senderId: "sender-1", senderType: 1, senderNickname: "Sender" }),
						content: expect.objectContaining({ text: "hello from CLI integration" })
					})
				})
			});
			await vi.waitFor(
				(): void => {
					expect(child!.exitCode, output).toBeNull();
					expect(hooks).toEqual([
						{ hook: "postStart", userId: USER_ID },
						{ hook: "preMessage", userId: USER_ID, msg },
						{ hook: "postMessage", userId: USER_ID, msg }
					]);
				},
				{ timeout: 5000 }
			);
		} catch (error) {
			throw new Error(`CLI integration failed. Child output:\n${output}`, { cause: error });
		} finally {
			if (child) await stopChild(child);
			for (const connection of websocket.clients) connection.terminate();
			await new Promise<void>((resolve, reject) => websocket.close((error) => (error ? reject(error) : resolve())));
			upstream.closeAllConnections();
			await new Promise<void>((resolve, reject) => upstream.close((error) => (error ? reject(error) : resolve())));
			await rm(directory, { recursive: true, force: true });
		}
	}, 20000);
});
