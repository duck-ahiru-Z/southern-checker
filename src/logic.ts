import initial from "../data.json" with { type: "json" };
let data = initial;
export const snapshot = initial;
type Counts = {
	attempts: number;
	success: number;
	changes: number;
	pairs: number;
	marked: number;
	matches: number;
	trains: number;
	estimatedPremium: number;
};
export function statistics() {
	return (
		(data as typeof initial & { statistics?: Record<string, Counts> })
			.statistics ?? {}
	);
}
export function install(next: typeof initial) {
	if (
		!Number.isFinite(Date.parse(next.checked)) ||
		Date.parse(next.checked) < Date.parse(checked) ||
		!next.calendar ||
		!next.records ||
		!Object.keys(next.calendar).length
	)
		throw Error();
	for (const dir of ["up", "down"] as const)
		for (const kind of ["weekday", "holiday"] as const) {
			const rows = next.table[dir][kind];
			if (
				rows.length !== 34 ||
				rows.some(
					(r, i) =>
						r.number !== 2 * i + (dir === "up" ? 2 : 1) ||
						r.times.length !== 12 ||
						typeof r.p !== "boolean",
				)
			)
				throw Error();
		}
	const validated = readRecords(next.records);
	data = next;
	records = validated;
	calendar = next.calendar;
	checked = next.checked;
}
export const title = "南海電気鉄道特急サザン判定システム";
export const stations =
	"なんば 新今宮 天下茶屋 堺 岸和田 泉佐野 尾崎 みさき公園 和歌山大学前 和歌山市 和歌山港".split(
		" ",
	);
export const sources = {
	actual: "実車確認",
	seat: "座席表から推定",
	operation: "運用から推定",
	forecast: "統計的予測",
	plan: "公式運行予定",
	unknown: "判定材料なし",
	conflict: "情報の矛盾",
};
export type Evidence = {
	source: keyof typeof sources;
	model: number;
	checked: string;
};
function readRecords(input: unknown): Record<string, Evidence[]> {
	if (!input || typeof input !== "object" || Array.isArray(input))
		throw Error("Invalid records");
	const result: Record<string, Evidence[]> = {};
	for (const [key, items] of Object.entries(input)) {
		if (
			!/^\d{4}-\d{2}-\d{2}\/([1-9]|[1-5]\d|6[0-8])$/.test(key) ||
			!Array.isArray(items)
		)
			throw Error("Invalid train record");
		result[key] = items.map((item) => {
			if (
				!item ||
				!["seat", "actual", "operation", "forecast"].includes(item.source) ||
				![12000, 10000].includes(item.model) ||
				typeof item.checked !== "string" ||
				!Number.isFinite(Date.parse(item.checked))
			)
				throw Error("Invalid evidence");
			return { source: item.source, model: item.model, checked: item.checked };
		});
	}
	return result;
}
export let records = readRecords(data.records);
export let calendar = data.calendar as Record<string, string>;
export let checked = data.checked;
export const day = (ms: number) =>
	new Date(ms + 32400000).toISOString().slice(0, 10);
export const start = (d: string) => Date.parse(d + "T00:00:00+09:00");
export const offset = (d: string, n: number) => day(start(d) + n * 86400000);
export const minute = (ms: number, d: string) =>
	Math.floor((ms - start(d)) / 60000);
const pad = (v: number) => String(v).padStart(2, "0");
export const time = (m: number) => pad(Math.floor(m / 60)) + ":" + pad(m % 60);
export const label = (d: string) =>
	Number(d.slice(5, 7)) +
	"月" +
	Number(d.slice(8)) +
	"日（" +
	"日月火水木金土"[new Date(d).getUTCDay()] +
	"）";
export function classify(p: boolean, items: Evidence[], now: number): Evidence {
	const evidence = items.filter(
		(x) =>
			Date.parse(x.checked) <= now &&
			(x.source === "actual" || now - Date.parse(x.checked) < 86400000),
	);
	const latest = evidence
		.filter((x) => x.source === "seat")
		.map((x) => x.checked)
		.sort()
		.at(-1);
	for (let i = evidence.length - 1; i >= 0; i--)
		if (evidence[i].source === "seat" && evidence[i].checked !== latest)
			evidence.splice(i, 1);
	if (p) evidence.push({ source: "plan", model: 12000, checked });
	if (new Set(evidence.map((x) => x.model)).size > 1)
		return { model: 0, source: "conflict", checked: "" };
	return (
		evidence.sort(
			(a, b) =>
				Object.keys(sources).indexOf(a.source) -
					Object.keys(sources).indexOf(b.source) ||
				b.checked.localeCompare(a.checked),
		)[0] ?? { model: 0, source: "unknown", checked: "" }
	);
}
export function trips(date: string, a: number, b: number, now: number) {
	const up = a > b,
		kind = calendar[date];
	if (a === b || !kind || now - Date.parse(checked) > 14 * 86400000) return [];
	const rows =
		data.table[up ? "up" : "down"][kind === "holiday" ? "holiday" : "weekday"];
	return rows
		.flatMap((r) => {
			const t = r.times;
			// 和歌山市のみ着発別。中間駅の着は掲載された発時刻を目安にする。
			const dep = t[up ? (a === 10 ? 0 : 11 - a) : a];
			const arr = t[up ? (b === 9 ? 1 : 11 - b) : b === 10 ? 11 : b];
			if (dep == null || arr == null || dep >= arr) return [];
			const end = up ? 0 : t[11] == null ? 9 : 10;
			return [
				{
					date,
					dep,
					arr,
					end,
					num: r.number,
					approx: b !== end && b !== 9,
					...classify(r.p, records[date + "/" + r.number] ?? [], now),
				},
			];
		})
		.sort((x, y) => x.dep - y.dep);
}
export type Trip = ReturnType<typeof trips>[number];
export function next(rows: Trip[], m: number) {
	const future = rows.filter((x) => x.dep >= m);
	const premium = future.find((x) => x.model === 12000);
	return { premium, near: future[0] === premium ? undefined : future[0] };
}

export function summary(items: Record<string, Evidence[]>, now: number) {
	type Bucket = Record<string, { count: number; p: number; total: number }>;
	const groups: Record<string, Bucket> = {
		実車確認: {},
		"情報源別（推定を含む）": {},
		"座席推定・曜日別": {},
		"座席推定・時間帯別": {},
		"座席推定・列車番号別": {},
		列車番号別: {},
		曜日別: {},
		時間帯別: {},
	};
	const dates = new Set(
		Object.keys(items)
			.map((k) => k.slice(0, 10))
			.filter((d) => d <= day(now) && calendar[d]),
	);
	for (const d of dates) {
		const kind = calendar[d] === "holiday" ? "holiday" : "weekday";
		for (const r of [...data.table.up[kind], ...data.table.down[kind]]) {
			const observations = items[d + "/" + r.number] ?? [];
			const count = (group: string, key: string, models: number[]) => {
				groups[group][key] ??= { count: 0, p: 0, total: 0 };
				const bucket = groups[group][key];
				bucket.total++;
				if (new Set(models).size === 1) {
					bucket.count++;
					if (models[0] === 12000) bucket.p++;
				}
			};
			const actual = observations
				.filter((x) => x.source === "actual")
				.map((x) => x.model);
			count("実車確認", "全体", actual);
			count(
				"曜日別",
				"日月火水木金土"[new Date(d).getUTCDay()] + "曜日",
				actual,
			);
			count(
				"時間帯別",
				Math.floor((r.times.find((v) => v !== null) ?? 0) / 60) + "時台",
				actual,
			);
			count("列車番号別", r.number + "号", actual);
			const latest = observations
				.filter((x) => x.source === "seat")
				.sort((a, b) => b.checked.localeCompare(a.checked))[0];
			const seats = latest ? [latest.model] : [];
			count(
				"座席推定・曜日別",
				"日月火水木金土"[new Date(d).getUTCDay()] + "曜日",
				seats,
			);
			count(
				"座席推定・時間帯別",
				Math.floor((r.times.find((v) => v !== null) ?? 0) / 60) + "時台",
				seats,
			);
			count("座席推定・列車番号別", r.number + "号", seats);
			for (const source of ["actual", "seat", "operation", "forecast"] as const)
				count(
					"情報源別（推定を含む）",
					sources[source],
					source === "seat"
						? seats
						: observations
								.filter((x) => x.source === source)
								.map((x) => x.model),
				);
		}
	}
	return groups;
}
