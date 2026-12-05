import { writeFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import type { PWss } from "@nanoyunhu/yunhu-protobuf-typeproto";
import type { ILogger } from "#/types.ts";
import { join } from "node:path";
import type { InferProtoModel } from "@saltify/typeproto";
import type { Context } from "#/core/context.ts";

export const CHAT_TYPE_ENUM = {
	// 用户
	USER: 1,
	// 群聊
	GROUP: 2,
	// 机器人
	BOT: 3
} as const satisfies Record<string, number>;

export type TChatTypeValues = (typeof CHAT_TYPE_ENUM)[keyof typeof CHAT_TYPE_ENUM];

export const CHAT_TYPE_TEXT = {
	[CHAT_TYPE_ENUM.USER]: "User",
	[CHAT_TYPE_ENUM.GROUP]: "Group",
	[CHAT_TYPE_ENUM.BOT]: "Bot"
} as const satisfies Record<TChatTypeValues, string>;

function getTypeAndId(
	ctx: Context,
	msg: InferProtoModel<typeof PWss.PushMessagePayload> | undefined
): { type: string; id: string } {
	// 机器人(私信)要单独处理
	if (!msg || !msg.chatId || !msg?.sender?.senderType || !msg?.sender?.senderId) return { type: "Unknown", id: "0" };
	let type: string;
	let id: string = msg?.chatId;
	if (msg?.chatType) {
		const typeText: string = CHAT_TYPE_TEXT[msg?.chatType] ?? "Unknown";
		if (id === ctx.accountData.userId) {
			type = CHAT_TYPE_TEXT[msg?.sender?.senderType] ?? "Unknown";
			id = msg?.sender?.senderId;
		} else type = typeText;
	} else type = "Unknown";
	return { type, id };
}

export function saveMessage(ctx: Context, msg: InferProtoModel<typeof PWss.PushMessage>, log: ILogger): void {
	const { type, id } = getTypeAndId(ctx, msg?.data?.value);
	const jsonPath: string = join(process.cwd(), "Nano_Yunhu", "Chats", type, id, "msg.json");
	const dirPath: string = join(process.cwd(), "Nano_Yunhu", "Chats", type, id);
	if (!existsSync(jsonPath)) {
		try {
			mkdirSync(dirPath, { recursive: true });
			writeFileSync(jsonPath, "[]", "utf-8");
		} catch (err) {
			log.error("Failed to create persistent file:", err);
			return;
		}
	}
	try {
		const persistentFile: InferProtoModel<typeof PWss.PushMessagePayload>[] = JSON.parse(
			readFileSync(jsonPath, "utf8")
		);
		persistentFile.push(msg?.data?.value);
		writeFileSync(
			jsonPath,
			JSON.stringify(
				persistentFile,
				(_key, value) => {
					return typeof value === "bigint" ? String(value) : value;
				},
				2
			),
			"utf-8"
		);
		log.trace("Saved message to:", jsonPath);
	} catch (err) {
		log.error("Failed to save persistent file:", err);
		return;
	}
}
