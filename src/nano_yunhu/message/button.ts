import type { TActionItem, TButtonData } from "./types/button_types.ts";
import type { ILogger } from "#/types.ts";

/**
 * 校验并提取一个按钮。
 * 忽略无效结构，只保留该按钮类型需要的字段。
 */
function parseActionItem(input: unknown): TActionItem | undefined {
	if (typeof input !== "object" || input === null || Array.isArray(input)) {
		return undefined;
	}

	const item = input as Record<string, unknown>;

	if (typeof item.text !== "string") {
		return undefined;
	}

	switch (item.actionType) {
		case 1:
			if (typeof item.url !== "string") {
				return undefined;
			}

			return {
				text: item.text,
				actionType: 1,
				url: item.url
			};

		case 2:
		case 3:
			if (typeof item.value !== "string") {
				return undefined;
			}

			return {
				text: item.text,
				actionType: item.actionType,
				value: item.value
			};

		default:
			return undefined;
	}
}

/**
 * 将嵌套数组中的有效按钮收集到同一行。
 * 使用显式栈，避免过深嵌套导致递归栈溢出。
 */
function parseRow(input: unknown): TActionItem[] {
	const row: TActionItem[] = [];
	const stack: unknown[] = [input];

	while (stack.length > 0) {
		const current = stack.pop();

		if (Array.isArray(current)) {
			// 逆序入栈，保证按钮原有顺序不变
			for (let i = current.length - 1; i >= 0; i--) {
				stack.push(current[i]);
			}
			continue;
		}

		const item = parseActionItem(current);
		if (item !== undefined) {
			row.push(item);
		}
	}

	return row;
}

export function parseButton(button: string, log: ILogger): TButtonData | undefined {
	const source = button.trim();

	if (source.length === 0 || source === "null") {
		return undefined;
	}

	let data: unknown;

	try {
		data = JSON.parse(source);
	} catch (e) {
		log.error("解析按钮失败:", button);
		log.error(e);
		return undefined;
	}

	// 最外层必须是数组，其他结构直接忽略
	if (!Array.isArray(data)) {
		return undefined;
	}

	const result: TButtonData = [];

	for (const entry of data) {
		const row = parseRow(entry);

		if (row.length > 0) {
			result.push(row);
		}
	}

	return result.length > 0 ? result : undefined;
}
