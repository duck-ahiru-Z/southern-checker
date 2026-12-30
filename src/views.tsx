import { useState } from "react";
import {
	calendar,
	statistics,
	stations,
	offset,
	label,
	records,
	summary,
	time,
	sources,
} from "./logic";

export function CalendarGrid({
	selected,
	today,
	choose,
}: {
	selected: string;
	today: string;
	choose: (d: string) => void;
}) {
	const days = Object.keys(calendar).filter((d) => d >= offset(today, -1));
	return (
		<div className="months">
			{Array.from(new Set(days.map((d) => d.slice(0, 7)))).map((month) => (
				<section key={month}>
					<h3>{month.replace("-", "年")}月</h3>
					<div className="week">
						{Array.from("日月火水木金土").map((x) => (
							<b key={x}>{x}</b>
						))}
						{days
							.filter((d) => d.startsWith(month))
							.map((d) => (
								<button
									type="button"
									style={{ gridColumn: new Date(d).getUTCDay() + 1 }}
									aria-label={label(d)}
									key={d}
									aria-current={selected === d ? "date" : undefined}
									className={calendar[d]}
									onClick={() => choose(d)}
								>
									{Number(d.slice(8))}
									<small>
										{today === d
											? "今日"
											: calendar[d] === "holiday"
												? "土休日"
												: "平日"}
									</small>
								</button>
							))}
					</div>
				</section>
			))}
		</div>
	);
}
export function Favorites({
	fav,
	save,
	applyRoute,
}: {
	fav: string[];
	save: (v: string[]) => void;
	applyRoute: (a: number, b: number) => void;
}) {
	const [edit, set] = useState("");
	return (
		<div className="favorites">
			<section>
				<h3>登録済み区間</h3>
				{!fav.length && <p>登録した区間はありません。</p>}
				{fav.map((k) => {
					const [a, b] = k.split("-").map(Number);
					return (
						<div key={k} className="line">
							<button type="button" onClick={() => applyRoute(a, b)}>
								{stations[a]} → {stations[b]}
							</button>
							<button type="button" onClick={() => set(k)}>
								編集
							</button>
							<button
								type="button"
								onClick={() => {
									save(fav.filter((f) => f !== k));
									set("");
								}}
							>
								削除
							</button>
						</div>
					);
				})}
			</section>
			<form
				key={edit}
				onSubmit={(e) => {
					e.preventDefault();
					const f = new FormData(e.currentTarget),
						k = f.get("a") + "-" + f.get("b");
					if (f.get("a") === f.get("b") || (fav.includes(k) && k !== edit)) {
						alert("異なる駅で未登録の区間を選択してください");
						return;
					}
					save(edit ? fav.map((x) => (x === edit ? k : x)) : [...fav, k]);
					set("");
				}}
			>
				<h3>{edit ? "区間を編集" : "区間を追加"}</h3>
				{["a", "b"].map((n, i) => (
					<label className="line" key={n}>
						{i ? "降車駅" : "乗車駅"}
						<select name={n} defaultValue={(edit || "8-0").split("-")[i]}>
							{stations.map((s, j) => (
								<option value={j} key={s}>
									{s}
								</option>
							))}
						</select>
					</label>
				))}
				<button className="home" type="submit">
					{edit ? "変更を保存" : "追加する"}
				</button>
				{edit && (
					<button className="home" type="button" onClick={() => set("")}>
						キャンセル
					</button>
				)}
			</form>
		</div>
	);
}
export function History({
	stats,
	today,
	now,
}: {
	stats: boolean;
	today: string;
	now: number;
}) {
	const dates = Array.from(
		new Set(
			Object.keys(records)
				.map((k) => k.split("/")[0])
				.filter((d) => d <= today),
		),
	)
		.sort()
		.reverse();
	const [dir, setDir] = useState(0);
	const [group, setGroup] = useState("曜日別");
	if (!dates.length)
		return <p>データ蓄積中です。公式運行予定は実績に含めません。</p>;
	if (!stats)
		return (
			<>
				<div className="filters">
					{["上り", "下り"].map((v, i) => (
						<button
							type="button"
							key={v}
							aria-pressed={dir === i}
							onClick={() => setDir(i)}
						>
							{v}
						</button>
					))}
				</div>
				<p>
					座席表による推定と実車確認を分けて表示します。時刻は日本時間です。
				</p>
				<div className="matrix">
					<table>
						<thead>
							<tr>
								<th>列車</th>
								{dates.map((d) => (
									<th key={d}>{label(d)}</th>
								))}
							</tr>
						</thead>
						<tbody>
							{Array.from({ length: 34 }, (_, i) => 2 * i + 2 - dir).map(
								(n) => (
									<tr key={n}>
										<th>{n}号</th>
										{dates.map((d) => (
											<td key={d}>
												{records[d + "/" + n]?.map((x) => (
													<div
														className={x.model === 12000 ? "blue" : "warm"}
														key={x.checked + x.source + x.model}
													>
														{x.checked.slice(5, 10)}{" "}
														{time(
															Number(x.checked.slice(11, 13)) * 60 +
																Number(x.checked.slice(14, 16)),
														)}
														<br />
														{sources[x.source]}・{x.model}系
													</div>
												)) ?? "—"}
											</td>
										))}
									</tr>
								),
							)}
						</tbody>
					</table>
				</div>
			</>
		);
	const groups = summary(records, now);
	const days = Object.entries(statistics()).sort().reverse();
	const percent = (n: number, d: number) =>
		d ? Math.round((n * 100) / d) + "%" : "—";
	return (
		<>
			<p>
				実車確認の割合と、情報源別の推定を分けています。取得率の分母は記録のある日の対象列車数です。
			</p>
			{days.length > 0 && (
				<>
					<h3>観測結果（日別）</h3>
					<div className="matrix dailyStats">
						<table>
							<thead>
								<tr>
									<th>運行日</th>
									<th>取得成功率</th>
									<th>P印一致率</th>
									<th>前夜からの変更率</th>
									<th>推定プレミアム割合</th>
								</tr>
							</thead>
							<tbody>
								{days.map(([date, v]) => (
									<tr key={date}>
										<th>{date}</th>
										<td data-label="取得成功率">
											{percent(v.success, v.attempts)}
										</td>
										<td data-label="P印一致率">
											{percent(v.matches, v.marked)}
										</td>
										<td data-label="前夜からの変更率">
											{percent(v.changes, v.pairs)}
										</td>
										<td data-label="推定プレミアム割合">
											{percent(v.estimatedPremium, v.trains)}
										</td>
									</tr>
								))}
							</tbody>
						</table>
					</div>
				</>
			)}
			<div className="stats">
				<div>
					{Object.keys(groups).map((k) => (
						<button
							type="button"
							className="line"
							key={k}
							aria-pressed={group === k}
							onClick={() => setGroup(k)}
						>
							{k}
						</button>
					))}
				</div>
				<div className="matrix">
					<table>
						<thead>
							<tr>
								<th>{group}</th>
								<th>取得数</th>
								<th>取得率</th>
								<th>プレミアム割合</th>
							</tr>
						</thead>
						<tbody>
							{Object.entries(groups[group]).map(([k, v]) => (
								<tr key={k}>
									<th>{k}</th>
									<td>
										{v.count} / {v.total}
									</td>
									<td>{Math.round((v.count * 100) / v.total)}%</td>
									<td>
										{v.count ? (
											<>
												<meter min={0} max={v.count} value={v.p} />
												{Math.round((v.p * 100) / v.count)}%
											</>
										) : (
											"蓄積中"
										)}
									</td>
								</tr>
							))}
						</tbody>
					</table>
				</div>
			</div>
		</>
	);
}
