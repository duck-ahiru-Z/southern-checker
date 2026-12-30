import { useState, useEffect, useLayoutEffect, Fragment } from "react";
import { createRoot } from "react-dom/client";
import {
	ArrowRightLeft,
	ChevronRight,
	ChevronLeft,
	ChevronDown,
	Calendar,
	Clock,
	Menu,
	Star,
	SlidersHorizontal,
	ExternalLink,
	ArrowUp,
} from "lucide-react";
import "@fontsource/roboto-condensed/latin-700.css";
import "./style.css";
import {
	summary,
	title,
	stations as S,
	sources,
	calendar,
	day,
	minute,
	offset,
	time,
	label,
	trips,
	next,
	checked,
	records,
	type Trip,
} from "./logic.ts";

document.title = title;
const ticket = (
	<a
		className="ticket"
		href="https://www.club-nankai.jp/"
		target="_blank"
		rel="noreferrer"
	>
		南海公式チケットレスサービス <ExternalLink />
	</a>
);
const tabs = ["全列車", "現在時刻以降", "プレミアムのみ"];
const menu = [
	"お気に入り区間",
	"運行履歴",
	"車両紹介",
	"統計情報",
	"表示設定",
	"サイトについて",
];
const P = <strong>P</strong>;
const vehicle = (t: Trip) =>
	t.model === 12000
		? "プレミアム"
		: t.model
			? "通常"
			: t.source === "conflict"
				? "矛盾"
				: "未確認";
const stamp = (s: string) =>
	s ? s.slice(5, 10).replace("-", "/") + " " + s.slice(11, 16) : "—";
const defaults = { a: 8, b: 0, fav: [] as string[], tab: 0, dim: true };
function read() {
	try {
		return {
			...defaults,
			...JSON.parse(localStorage.getItem("southern") || "{}"),
		} as typeof defaults;
	} catch {
		return defaults;
	}
}
function App() {
	const [prefs, set] = useState(read);
	const { a, b, fav, tab, dim } = prefs;
	function save(change: Partial<typeof prefs>) {
		const obj = { ...prefs, ...change };
		set(obj);
		try {
			localStorage.setItem("southern", JSON.stringify(obj));
		} catch {
			alert("端末に保存できませんでした");
		}
	}
	const [now, tick] = useState(Date.now);
	const [fixed, date] = useState("");
	const [manual, at] = useState<number | null>(null);
	const [page, open] = useState("");
	const [detail, select] = useState<Trip>();
	useEffect(() => {
		const refresh = () => tick(Date.now());
		const id = setInterval(refresh, 10000);
		document.addEventListener("visibilitychange", refresh);
		return () => {
			clearInterval(id);
			document.removeEventListener("visibilitychange", refresh);
		};
	}, []);
	const today = day(now),
		d = fixed || today,
		live = minute(now, d);
	const m = manual ?? Math.max(0, live);
	const prior = offset(d, -1);
	const carry = trips(prior, a, b, now)
		.filter((t) => t.dep >= 1440)
		.map((t) => ({ ...t, dep: t.dep - 1440, arr: t.arr - 1440 }));
	const rows = [...carry, ...trips(d, a, b, now)];
	const { premium, near } = next(rows, m);
	const list = rows.filter(
		(t) => tab === 0 || (tab === 1 ? t.dep >= m : t.model === 12000),
	);
	const key = a + "-" + b,
		star = fav.includes(key);
	const go = (p = "") => {
		open(p);
		window.scrollTo(0, 0);
	};
	function choose(value: string) {
		date(value === today ? "" : value);
		at(null);
		go();
	}
	function show(t: Trip) {
		select(t);
		go("列車詳細");
	}
	function reset() {
		choose(today);
		save({ tab: 1 });
	}
	const link = (p: string) => (
		<button type="button" key={p} className="line" onClick={() => go(p)}>
			{p}
			<ChevronRight />
		</button>
	);
	const kind = (v: string) =>
		calendar[v] === "holiday"
			? "土休日ダイヤ"
			: calendar[v] === "weekday"
				? "平日ダイヤ"
				: "対象外";
	const dateText = (d === today ? "今日  " : "") + label(d);
	function hero(t: Trip, isP: boolean) {
		return (
			<button
				type="button"
				className={
					"hero " +
					(isP ? "blue" : "warm") +
					(premium && !isP ? " compact" : "")
				}
				onClick={() => show(t)}
			>
				<span>
					<b>
						{isP ? P : <i />}
						{isP ? "次のサザン・プレミアム" : "直近のサザン"}
					</b>
					<small className="brief">
						{t.num}号・{vehicle(t)}
					</small>
					<b className="remain">
						{manual !== null ? "指定から " : d === today ? "あと " : ""}
						{manual !== null || d === today ? t.dep - m + " 分" : label(d)}
					</b>
				</span>
				<span className="times">
					<b>
						{time(t.dep)}
						<small> 発</small>
					</b>{" "}
					→{" "}
					<b>
						{time(t.arr)}
						<small> 着</small>
					</b>
				</span>
				<span className="extra">
					<b>
						サザン{t.num}号・{S[t.end]}行き
					</b>
					所要{t.arr - t.dep}分
				</span>
				<span className="extra minor">
					{t.model ? t.model + "系" : vehicle(t)}　{sources[t.source]}
					<span>最終確認 {stamp(t.checked)}</span>
				</span>
			</button>
		);
	}
	const route = (from: boolean) => (
		<button
			type="button"
			className="station"
			onClick={() => go(from ? "乗車駅を選択" : "降車駅を選択")}
		>
			<small>{from ? "乗" : "降"}車駅</small>
			{S[from ? a : b]} <ChevronDown />
		</button>
	);
	const marker = (
		<div className="marker">
			{manual !== null ? "指定" : "現在"} {time(m)}
		</div>
	);
	const cursor = list.findIndex((t) => t.dep >= m);
	const scrollKey = [a, b, d, manual, tab, page, cursor].join("/");
	useLayoutEffect(() => {
		const align = () => {
			const box = document.querySelector(".scroll");
			const line = box?.querySelector<HTMLElement>(".marker");
			if (box && scrollKey)
				box.scrollTop = line
					? Math.max(
							0,
							line.offsetTop -
								(box.querySelector(".row")?.clientHeight ?? 0) -
								1,
						)
					: 0;
		};
		align();
		window.addEventListener("resize", align);
		return () => window.removeEventListener("resize", align);
	}, [scrollKey]);
	const filters = (
		<div className="filters">
			{tabs.map((x, i) => (
				<button
					type="button"
					key={x}
					aria-pressed={tab === i}
					onClick={() => save({ tab: i })}
				>
					{x}
				</button>
			))}
		</div>
	);
	const back = (
		<button type="button" className="back" onClick={reset}>
			<ArrowUp /> 現在時刻に戻る
		</button>
	);
	const header = (
		<header>
			<div>
				<h1>
					{title.slice(0, 6)}
					<br />
					{title.slice(6)}
				</h1>
				<small>非公式</small>
				{!page && (
					<>
						<nav>
							{["発車案内", menu[1], menu[2], menu[4]].map((v, i) => (
								<button type="button" key={v} onClick={() => go(i ? v : "")}>
									{v}
								</button>
							))}
						</nav>
						<button
							type="button"
							className="settings"
							aria-label="表示設定"
							onClick={() => go(menu[4])}
						>
							<SlidersHorizontal />
						</button>
						<button
							type="button"
							aria-label="メニュー"
							onClick={() => go("メニュー")}
						>
							<Menu />
						</button>
					</>
				)}
			</div>
		</header>
	);
	if (page) {
		const t = detail,
			from = page === "乗車駅を選択";
		return (
			<>
				{header}
				<article>
					<h2>
						<button type="button" onClick={() => go()}>
							<ChevronLeft />
							戻る
						</button>
						{page}
					</h2>
					{page === "メニュー" ? (
						<>
							<h3>列車を調べる</h3>
							{menu.slice(0, 4).map(link)}
							<h3>設定・ご案内</h3>
							{menu.slice(4).map(link)}
							<h3>南海電鉄公式サイト</h3>
							{ticket}
						</>
					) : page.endsWith("駅を選択") ? (
						<>
							<h3>
								{from ? "降車駅" : "乗車駅"}　{S[from ? b : a]}
							</h3>
							{S.map((s, i) => (
								<button
									type="button"
									className="line"
									key={s}
									disabled={i === (from ? b : a)}
									onClick={() => {
										save(from ? { a: i } : { b: i });
										go();
									}}
								>
									<span>
										<small>{String(i + 1).padStart(2, "0")}　</small>
										{s}
									</span>
									<ChevronRight />
								</button>
							))}
						</>
					) : page === "日付を選択" ? (
						<>
							<h3>乗車日（日本時間）</h3>
							<button
								type="button"
								className="line"
								onClick={() => choose(today)}
							>
								今日に戻る
								<ChevronRight />
							</button>
							{Object.keys(calendar)
								.filter((v) => v >= offset(today, -1))
								.map((v) => (
									<button
										type="button"
										className="line"
										key={v}
										onClick={() => choose(v)}
									>
										{label(v)}
										<small>{kind(v)} 〉</small>
									</button>
								))}
						</>
					) : page === "時刻を指定" ? (
						<>
							<h3>
								{dateText}　{S[a]} 発
							</h3>
							<form
								className="line"
								onSubmit={(e) => {
									e.preventDefault();
									const [h, v] = String(
										new FormData(e.currentTarget).get("time"),
									)
										.split(":")
										.map(Number);
									at(h * 60 + v);
									save({ tab: 1 });
									go();
								}}
							>
								<input
									required
									type="time"
									name="time"
									aria-label="発車時刻"
									defaultValue={time(m % 1440)}
								/>
								<button type="submit">指定する 〉</button>
							</form>
							{back}
							{rows.map((r) => (
								<button
									type="button"
									className="line"
									key={r.date + r.num}
									onClick={() => {
										at(r.dep);
										save({ tab: 1 });
										go();
									}}
								>
									{time(r.dep)} 発 <small>サザン{r.num}号 〉</small>
								</button>
							))}
						</>
					) : page === menu[0] ? (
						<>
							{!fav.length && <p>登録した区間はありません。</p>}
							{fav.map((k) => {
								const [x, y] = k.split("-").map(Number);
								return (
									<div className="line" key={k}>
										<button
											type="button"
											onClick={() => {
												save({ a: x, b: y });
												go();
											}}
										>
											{S[x]} → {S[y]}
										</button>
										<button
											type="button"
											onClick={() => save({ fav: fav.filter((f) => f !== k) })}
										>
											削除
										</button>
									</div>
								);
							})}
						</>
					) : page === menu[4] ? (
						<>
							<h3>時刻表の初期表示</h3>
							{filters}
							<label className="line">
								発車済みの列車を薄く表示
								<input
									type="checkbox"
									checked={dim}
									onChange={() => save({ dim: !dim })}
								/>
							</label>
							{link(menu[0])}
							{link(menu[5])}
						</>
					) : page === menu[2] ? (
						<>
							<h3>{P}12000系・サザン・プレミアム</h3>
							<p>指定席1号車は50席。青とオレンジの曲線が目印です。</p>
							<h3>
								<i />
								10000系・通常サザン
							</h3>
							<p>指定席1号車は64席です。</p>
							<h3>座席表での見分け方</h3>
							<p>
								予約済みを含む1号車の全座席番号を確認します。空席数では判定できません。車両変更の可能性があります。
							</p>
							{ticket}
						</>
					) : page === menu[5] ? (
						<>
							<p>
								{title}{" "}
								は個人運営の非公式サービスです。遅延や臨時変更には対応していません。中間駅の着時刻は掲載の発時刻を目安にしています。
							</p>
							<p>
								公式PDF確認　{stamp(checked)} JST
								<br />
								土休日のP印は運行予定です。P印のない列車の車両は未確認です。区間と設定はこの端末に保存します。
							</p>
							<a
								className="line"
								href="https://www.nankai.co.jp/traffic/express/sazan.html"
							>
								南海電鉄 特急サザン・時刻表
								<ExternalLink />
							</a>
							<a
								className="line"
								href="https://www.nankai.co.jp/traffic/info/southern12000.html"
							>
								サザン・プレミアム
								<ExternalLink />
							</a>
							{ticket}
						</>
					) : page === menu[1] || page === menu[3] ? (
						<>
							<History stats={page === menu[3]} today={today} now={now} />
							{link(page === menu[1] ? menu[3] : menu[1])}
						</>
					) : (
						t && (
							<>
								<h3>{label(t.date)} 運行分</h3>
								<div className="line navy">
									サザン{t.num}号 <span>{S[t.end]}行き</span>
								</div>
								<div className="line">
									{S[a]}
									<b>{time(t.dep)} 発</b>
								</div>
								<div className="line">
									{S[b]}
									<b>
										{time(t.arr)} 着{t.approx ? "（目安）" : ""}
									</b>
								</div>
								<div className="line">
									所要時間<span>{t.arr - t.dep}分</span>
								</div>
								<h3>指定席の車両</h3>
								<div className="line">
									車両形式
									<span>
										{t.model ? t.model + "系・" : ""}
										{vehicle(t)}
									</span>
								</div>
								<div className="line">
									判定根拠<span>{sources[t.source]}</span>
								</div>
								<div className="line">
									最終確認<span>{stamp(t.checked)}</span>
								</div>
								<p>
									車両は変更される場合があります。ご予約の際は公式の座席表をご確認ください。
								</p>
								{ticket}
								{link(menu[2])}
							</>
						)
					)}
					<button type="button" className="home" onClick={() => go()}>
						発車案内に戻る
					</button>
				</article>
			</>
		);
	}
	return (
		<>
			{header}
			<main>
				<section className="controls">
					<div className="route">
						{route(true)}
						<button
							type="button"
							aria-label="駅を入れ替え"
							onClick={() => save({ a: b, b: a })}
						>
							<ArrowRightLeft />
						</button>
						{route(false)}
						<button
							type="button"
							aria-label="お気に入り"
							aria-pressed={star}
							onClick={() =>
								save({
									fav: star ? fav.filter((k) => k !== key) : [...fav, key],
								})
							}
						>
							<Star fill={star ? "orange" : "none"} />
							<span>お気に入り</span>
						</button>
					</div>
					<div className="dates">
						<button
							type="button"
							aria-label="前日"
							disabled={!calendar[offset(d, -1)]}
							onClick={() => choose(offset(d, -1))}
						>
							<ChevronLeft />
							<span>前日</span>
						</button>
						<button type="button" onClick={() => go("日付を選択")}>
							<Calendar /> {dateText}
						</button>
						<small>{kind(d)}</small>
						<button
							type="button"
							aria-label="翌日"
							disabled={!calendar[offset(d, 1)]}
							onClick={() => choose(offset(d, 1))}
						>
							<span>翌日</span>
							<ChevronRight />
						</button>
					</div>
				</section>
				{manual !== null && (
					<button type="button" className="home" onClick={reset}>
						{time(m)} 指定中　現在時刻に戻る
					</button>
				)}
				<div className="heroes">
					{premium ? (
						hero(premium, true)
					) : (
						<div className="empty">
							{!calendar[d] || now - Date.parse(checked) > 14 * 86400000
								? "時刻表の確認期間外です"
								: near
									? "この後のプレミアムは未確認です"
									: rows.length
										? "この日の運行は終了しました"
										: "この区間の直通列車はありません"}
						</div>
					)}
					{near && hero(near, false)}
				</div>
				{premium && near && (
					<div className="compare">
						<b>プレミアムを待つと</b>
						<b>
							発車 ＋{premium.dep - near.dep}分 ／ 到着 ＋
							{premium.arr - near.arr}分
						</b>
					</div>
				)}
				{b !== 9 && b !== 0 && b !== 10 && (
					<small className="note">到着は中間駅の発時刻を使った目安です。</small>
				)}
				<div className="columns">
					<section className="board">
						<div className="heading">
							<h2>時刻表</h2>
							<button type="button" onClick={() => go("時刻を指定")}>
								<Clock /> 時刻を指定
							</button>
						</div>
						{filters}
						{back}
						<div className="row head">
							<span>発車</span>
							<span>到着</span>
							<span>列車</span>
							<span>車両</span>
							<span className="reason">判定根拠</span>
						</div>
						<div className="scroll">
							{list.map((t, i) => (
								<Fragment key={t.date + t.num}>
									{cursor === i && (manual !== null || d === today) && marker}
									<button
										type="button"
										className={
											"row " +
											(t.model === 12000 ? "blue " : "") +
											(dim && t.dep < live ? "past" : "")
										}
										onClick={() => show(t)}
									>
										<b>{time(t.dep)}</b>
										<b>{time(t.arr)}</b>
										<span>
											<span className="prefix">サザン</span>
											{t.num}号
										</span>
										<span className="car">
											{t.model === 12000 ? P : t.model ? <i /> : null}
											{vehicle(t)}
										</span>
										<span className="reason">{sources[t.source]}</span>
										<ChevronRight />
									</button>
								</Fragment>
							))}
							{!list.length && <p>該当する列車がありません。</p>}
						</div>
						{back}
					</section>
					<aside>
						<section>
							<h3>車両表示の見方</h3>
							<div className="line blue">
								<b>{P}プレミアム</b>12000系
							</div>
							<div className="line warm">
								<b>
									<i />
									通常
								</b>
								10000系
							</div>
							<div className="line">
								未確認<span>判定材料なし</span>
							</div>
							<p>
								運行予定や座席表からの推定は、実車で確認した情報ではありません。
							</p>
						</section>
						<section>
							<b>指定席の予約</b>
							{ticket}
							<small>予約・購入は公式サイトで行います。</small>
						</section>
					</aside>
				</div>
				<footer>
					非公式サービス　｜　車両は変更される場合があります
					<button type="button" onClick={() => go(menu[5])}>
						サイトについて
					</button>
				</footer>
			</main>
		</>
	);
}
function History({
	stats,
	today,
	now,
}: {
	stats: boolean;
	today: string;
	now: number;
}) {
	const entries = Object.entries(records).filter(
		([k]) => k.slice(0, 10) <= today,
	);
	if (!entries.length)
		return <p>データ蓄積中です。公式運行予定は実績に含めません。</p>;
	if (!stats)
		return (
			<>
				{entries.reverse().map(([k, v]) => (
					<p key={k}>
						{k}号　
						{v
							.map(
								(x) =>
									sources[x.source] +
									x.model +
									"系（" +
									stamp(x.checked) +
									"）",
							)
							.join(" ／ ")}
					</p>
				))}
			</>
		);
	const groups = summary(records, now);
	return (
		<>
			<p>
				実車確認のある列車のみで割合を計算します。取得率の分母は記録のある日の全列車です。時間帯は始発駅基準です。
			</p>
			{Object.entries(groups).map(([k, g]) => (
				<Fragment key={k}>
					<h3>{k}</h3>
					{Object.entries(g).map(([name, v]) => (
						<p key={name}>
							{name}　{v.count}件　
							{v.count
								? "プレミアム " + Math.round((100 * v.p) / v.count) + "%"
								: "蓄積中"}{" "}
							{v.total
								? "／ 取得率 " + Math.round((100 * v.count) / v.total) + "%"
								: ""}
						</p>
					))}
				</Fragment>
			))}
		</>
	);
}
createRoot(document.getElementById("root") as HTMLElement).render(<App />);
