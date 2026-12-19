import { request } from "#/utils/http.ts";
import { type ILogger, TChatTypeValues, TWebRequestBase } from "#/types.ts";
import { BASE_URL, PMsgSend, PCommon, PMsg } from "@nanoyunhu/yunhu-protobuf-typeproto";
import type { InferProtoModel, InferProtoModelInput } from "@saltify/typeproto";
import type { Context } from "#/core/context.ts";

export async function sendMessage(
	ctx: Context,
	send: InferProtoModelInput<typeof PMsgSend.MsgSendRequest>,
	log: ILogger
): Promise<InferProtoModel<typeof PMsg.MsgSendResponse> | undefined> {
	const buffer = PMsgSend.MsgSendRequest.encode(send);

	const response = await request<typeof PMsg.MsgSendResponse, InferProtoModel<typeof PCommon.ThinResponse>>(
		`${BASE_URL.v1}msg/send-message`,
		{ method: "POST", headers: { token: ctx.accountData.token }, body: Buffer.from(buffer) },
		log,
		ctx.appConfig.network.httpTimeoutMs,
		PMsg.MsgSendResponse
	);
	if (response.success && response.data.header.code === 1) {
		log.trace("Data:", response.data);
		return response.data;
	}
	if (response.success) log.debug("Failed:", response.data);
	else log.debug("Failed:", response.error);
	return undefined;
}

export async function forwardMessage(
	ctx: Context,
	msgId: string,
	chatType: TChatTypeValues,
	target: { chatId: string; chatType: TChatTypeValues }[],
	log: ILogger
): Promise<TWebRequestBase | undefined> {
	const response = await request<TWebRequestBase, TWebRequestBase>(
		`${BASE_URL.v1}msg/msg-forward`,
		{
			method: "POST",
			headers: { token: ctx.accountData.token },
			body: JSON.stringify({ msgId, chatType, receive: target })
		},
		log,
		ctx.appConfig.network.httpTimeoutMs
	);
	if (response.success && response.data.code === 1) {
		log.trace("Data:", response.data);
		return response.data;
	}
	if (response.success) log.debug("Failed:", response.data);
	else log.debug("Failed:", response.error);
	return undefined;
}

export async function listMessageByMidSeq(
	ctx: Context,
	send: InferProtoModelInput<typeof PMsgSend.MsgListBySeqRequest>,
	log: ILogger
): Promise<InferProtoModel<typeof PMsg.MsgListBySeqResponse> | undefined> {
	const buffer = PMsgSend.MsgListBySeqRequest.encode(send);

	const response = await request<typeof PMsg.MsgListBySeqResponse, InferProtoModel<typeof PCommon.ThinResponse>>(
		`${BASE_URL.v1}msg/list-message-by-mid-seq`,
		{
			method: "POST",
			headers: { token: ctx.accountData.token },
			body: buffer
		},
		log,
		ctx.appConfig.network.httpTimeoutMs,
		PMsg.MsgListBySeqResponse
	);
	if (response.success && response.data.header.code === 1) {
		log.trace("Data:", response.data);
		return response.data;
	}
	if (response.success) log.debug("Failed:", response.data);
	else log.debug("Failed:", response.error);
	return undefined;
}

/**
 * 使用 ID 获取消息的封装函数
 * @description 自动处理请求，自动判断是否成功。
 * @returns 消息体，失败时返回 undefined。
 * @param ctx 上下文
 * @param msgId 消息 ID
 * @param chatType 聊天类型
 * @param chatId 聊天 ID
 * @param log Logger
 */
export async function getMessageById(
	ctx: Context,
	msgId: string,
	chatType: TChatTypeValues,
	chatId: string,
	log: ILogger
): Promise<InferProtoModel<typeof PMsg.MsgListResponseMsgItem> | undefined> {
	const result = await ctx.protocol.listMessageByMidSeq(
		{
			sequence: -1,
			chatType,
			chatId,
			afterSize: 1,
			msgId
		},
		log
	);
	const msgs = result?.msgs;
	return msgs?.length === 2 && msgs[1].msgId === msgId ? msgs[1] : undefined;
}
