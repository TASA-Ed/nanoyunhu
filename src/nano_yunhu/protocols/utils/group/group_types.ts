import type { PGroupSend } from "@nanoyunhu/yunhu-protobuf-typeproto";
import type { InferProtoModel } from "@saltify/typeproto";

export type TGroupCache = Omit<InferProtoModel<typeof PGroupSend.GroupEditRequest>, "header" | "chatId">;
