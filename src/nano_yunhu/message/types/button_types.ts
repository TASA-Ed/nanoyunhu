// 链接按钮
export type TUrlActionItem = {
	text: string;
	actionType: 1;
	url: string;
};

// value 按钮
export type TValueActionItem = {
	text: string;
	actionType: 2 | 3;
	value: string;
};

// 单个按钮类型
export type TActionItem = TUrlActionItem | TValueActionItem;

// 按钮列表类型，统一为二维数组
export type TButtonData = TActionItem[][];
