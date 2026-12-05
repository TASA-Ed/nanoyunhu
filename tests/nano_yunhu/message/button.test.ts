import { describe, expect, it, vi } from "vitest";
import { parseButton } from "#/nano_yunhu/message/button.ts";
import type { ILogger } from "#/types.ts";

function logger(): ILogger {
	return {
		trace: vi.fn(),
		debug: vi.fn(),
		info: vi.fn(),
		warn: vi.fn(),
		error: vi.fn(),
		child: vi.fn<ILogger["child"]>(),
		level: "info"
	};
}

describe("parseButton", (): void => {
	it.each(["[]", "", " \n\t", "null"])("treats %j as no buttons", (input: string): void => {
		const log = logger();
		expect(parseButton(input, log)).toBeUndefined();
		expect(log.error).not.toHaveBeenCalled();
	});

	it("preserves action types, string values and nested row order", (): void => {
		const log = logger();
		const link = { text: "link", actionType: 1, url: "https://example.invalid" };
		const action = { text: "action", actionType: 2, value: '{"id":"42","type":1}' };
		const empty = { text: "empty", actionType: 3, value: " " };
		const literal = { text: "null", actionType: 2, value: "null" };
		expect(parseButton(JSON.stringify([[link, [[action], empty]], literal]), log)).toEqual([
			[link, action, empty],
			[literal]
		]);
		expect(log.error).not.toHaveBeenCalled();
	});

	it("discards invalid buttons without losing valid neighbors or retaining unrelated fields", (): void => {
		const log = logger();
		const rows = [
			[
				null,
				{ text: "missing action", value: "value" },
				{ text: "unknown action", actionType: 4, value: "value" },
				{ text: "missing URL", actionType: 1 },
				{ text: "invalid URL", actionType: 1, url: 42 },
				{ text: "object value", actionType: 2, value: { id: "43" } },
				{ text: "missing value", actionType: 3 },
				{ text: 42, actionType: 2, value: "value" },
				{ text: "link", actionType: 1, url: "https://example.invalid", value: "ignored" },
				{ text: "plain value", actionType: 2, value: "broken", url: "ignored" }
			],
			[{}, null, []],
			[{ text: "good", actionType: 3, value: '{"id":1}' }]
		];
		expect(parseButton(JSON.stringify(rows), log)).toEqual([
			[
				{ text: "link", actionType: 1, url: "https://example.invalid" },
				{ text: "plain value", actionType: 2, value: "broken" }
			],
			[{ text: "good", actionType: 3, value: '{"id":1}' }]
		]);
		expect(log.error).not.toHaveBeenCalled();
	});

	it.each(["{}", "[{}]", "[null]"])("ignores unsupported button structures %j", (input: string): void => {
		const log = logger();
		expect(parseButton(input, log)).toBeUndefined();
		expect(log.error).not.toHaveBeenCalled();
	});

	it("reports malformed JSON", (): void => {
		const log = logger();
		expect(parseButton("{", log)).toBeUndefined();
		expect(log.error).toHaveBeenCalledWith("解析按钮失败:", "{");
		expect(log.error).toHaveBeenCalledWith(expect.any(SyntaxError));
	});
});
