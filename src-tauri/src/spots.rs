//! 아이콘을 어디에 놓을지 정한다. 자리만 계산하고 파일은 건드리지 않는다
use crate::{desktop::Item, tidy};
use serde::{Deserialize, Serialize};
use std::{collections::{BTreeMap, HashMap, HashSet}, os::windows::fs::MetadataExt, path::Path};

pub type Rect = (i32, i32, i32, i32);

/// 사용자가 원하는 배치. AI의 답이나 정리 수준 1단계가 만든다
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Wish { #[serde(default)] pub sort: String, #[serde(default)] pub groups: Vec<Group>, #[serde(default)] pub pins: Vec<Pin> }
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Group { pub what: String, #[serde(default)] pub area: Area, #[serde(default)] pub flow: String }
/// 주 모니터에서 차지하는 비율. 0부터 1까지다
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Area { pub x: f64, pub y: f64, pub w: f64, pub h: f64 }
impl Default for Area { fn default() -> Self { Area { x: 0.0, y: 0.0, w: 1.0, h: 1.0 } } }
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Pin { pub name: String, pub spot: String }

pub const KINDS: &str = "kinds";
/// 모을 자리. 종류마다 주 모니터 안의 비율과 배열 번호를 적는다. ALL은 따로 정하지 않은 모든 파일이다
pub type Places = BTreeMap<String, (f64, f64, u8)>;
/// 배열의 수. 네모로, 종류마다 가로줄, 종류마다 세로줄, 가로 한 줄, 세로 한 줄
pub const SHAPES: u8 = 5;
pub const ALL: &str = "*";
pub const WHATS: [&str; 5] = ["folders", "files", "shortcuts", "system", "rest"];
pub const SPOTS: [&str; 9] = ["top_left", "top", "top_right", "left", "center", "right", "bottom_left", "bottom", "bottom_right"];
/// 바탕화면의 시스템 아이콘. 셸 경로에 이 번호가 들어 있다
const SYSTEM: [(&str, &str); 6] = [("recycle_bin", "645FF040"), ("this_pc", "20D04FE0"), ("user_files", "59031A47"), ("network", "F02C1A0D"), ("control_panel", "5399E694"), ("control_panel", "26EE0668")];

impl Wish {
    /// 정리 수준 1단계의 배치
    pub fn usual() -> Self { Wish { sort: "type".into(), groups: ["system", "folders", "shortcuts", "files"].map(|w| Group { what: w.into(), area: Area::default(), flow: "columns".into() }).into(), pins: vec![] } }
    /// 폴더와 바로가기는 두고 파일만 종류별로 모은다. only가 있으면 그 파일만 새로 놓는다
    pub fn kinds(only: &[String]) -> Self { Wish { sort: KINDS.into(), groups: vec![], pins: only.iter().map(|n| Pin { name: n.clone(), spot: KINDS.into() }).collect() } }
    pub fn is_kinds(&self) -> bool { self.sort == KINDS }
    /// 쓸 수 없는 값을 버린다. 남는 것이 없으면 None
    pub fn clean(mut self) -> Option<Self> {
        if self.is_kinds() { self.sort.clear(); } // AI의 답으로는 쓰지 않는다
        self.groups.retain(|g| { let a = g.area; WHATS.contains(&g.what.as_str()) && [a.x, a.y, a.w, a.h].iter().all(|v| v.is_finite()) && a.w > 0.0 && a.h > 0.0 && a.x < 1.0 && a.y < 1.0 && a.x + a.w > 0.0 && a.y + a.h > 0.0 });
        self.pins.retain(|p| SPOTS.contains(&p.spot.as_str()) && !p.name.trim().is_empty());
        self.groups.truncate(12); self.pins.truncate(50);
        (!self.groups.is_empty() || !self.pins.is_empty()).then_some(self)
    }
}

pub fn token(path: &str) -> Option<&'static str> { if !path.starts_with("::") { return None; } let p = path.to_uppercase(); SYSTEM.iter().find(|s| p.contains(s.1)).map(|s| s.0) }
/// 아직 만들지 않은 폴더는 경로 끝에 \\를 붙여 알린다
fn name(p: &str) -> String { p.trim_end_matches('\\').rsplit('\\').next().unwrap_or(p).to_lowercase() }
/// folders, files, shortcuts, system 가운데 하나
pub fn what(path: &str) -> &'static str {
    let p = Path::new(path);
    if path.starts_with("::") { "system" } else if matches!(p.extension().map(|e| e.to_string_lossy().to_lowercase()).as_deref(), Some("lnk" | "url" | "appref-ms")) { "shortcuts" } else if path.ends_with('\\') || p.is_dir() { "folders" } else { "files" }
}
/// 숫자는 크기로 견준다. 2.png가 10.png보다 앞이다
fn natural(s: &str) -> Vec<(bool, u64, String)> {
    let (mut out, mut c) = (vec![], s.chars().peekable());
    while let Some(f) = c.peek().copied() {
        let digit = f.is_ascii_digit(); let mut t = String::new();
        while let Some(n) = c.next_if(|n| n.is_ascii_digit() == digit) { t.push(n); }
        out.push(if digit { (false, t.parse().unwrap_or(u64::MAX), t) } else { (true, 0, t) });
    }
    out
}
type Key = (u64, String, Vec<(bool, u64, String)>);
fn key(path: &str, sort: &str) -> Key {
    let (n, m) = (name(path), std::fs::metadata(path).ok());
    let kind = || Path::new(path).extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default();
    match sort {
        "type" => (if what(path) == "folders" { 1 } else { tidy::group(Path::new(path)) as u64 }, kind(), natural(&n)),
        "created" => (u64::MAX - m.map_or(0, |m| m.creation_time()), String::new(), natural(&n)), // 최근 것이 앞이다
        "edited" => (u64::MAX - m.map_or(0, |m| m.last_write_time()), String::new(), natural(&n)),
        _ => (0, String::new(), natural(&n)),
    }
}

/// 화면과 아이콘의 크기. 모두 화면 px
pub struct Ground { /** 주 모니터 전체 */ pub full: Rect, /** 모니터마다 아이콘을 놓을 수 있는 영역. 주 모니터가 앞이다 */ pub rooms: Vec<Rect>, pub gap: (i32, i32), pub icon: i32, /** 기준 칸의 자리 */ pub base: (i32, i32), /** Windows가 격자에 맞추는지 */ pub snap: bool }
/// 묶음마다 몇 개를 원하는 자리에 놓았는지
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Count { pub what: String, pub all: usize, pub placed: usize }
#[derive(Clone, Debug)]
pub struct Layout { pub items: Vec<Item>, pub counts: Vec<Count>, pub pinned: usize }

impl Ground {
    /// 방 안의 칸. 줄과 칸 순서로 준다
    fn cells(&self, r: Rect, own: bool) -> Vec<Vec<(i32, i32)>> {
        let (g, m) = (self.gap, ((self.gap.0 - self.icon) / 2).max(0));
        let (cols, rows, x0, y0);
        if own { // 격자에 묶이지 않으면 영역 가운데에 맞춘다
            cols = r.2 / g.0; rows = r.3 / g.1; x0 = r.0 + (r.2 - cols * g.0) / 2 + m; y0 = r.1 + (r.3 - rows * g.1) / 2;
        } else {
            let o = self.rooms.iter().find(|o| r.0 >= o.0 && r.0 < o.0 + o.2 && r.1 >= o.1 && r.1 < o.1 + o.3).or(self.rooms.first()).copied().unwrap_or(r);
            let (bx, by) = (o.0 + (self.base.0 - o.0).rem_euclid(g.0), o.1 + (self.base.1 - o.1).rem_euclid(g.1));
            // 이름표가 영역 밖으로 조금 나가는 것은 괜찮다. 아이콘 그림은 안에 있어야 한다
            x0 = bx + (r.0 - bx).max(0).div_euclid(g.0) * g.0 + if (r.0 - bx).max(0) % g.0 > 0 { g.0 } else { 0 };
            y0 = by + (r.1 - by).max(0).div_euclid(g.1) * g.1 + if (r.1 - by).max(0) % g.1 > 0 { g.1 } else { 0 };
            cols = ((r.0 + r.2 - self.icon - x0).div_euclid(g.0) + 1).max(0); rows = ((r.1 + r.3 - g.1 - y0).div_euclid(g.1) + 1).max(0);
        }
        (0..rows).map(|n| (0..cols).map(|c| (x0 + c * g.0, y0 + n * g.1)).collect()).collect()
    }
    fn hit(&self, a: (i32, i32), b: (i32, i32)) -> bool { (a.0 - b.0).abs() < self.gap.0 * 17 / 20 && (a.1 - b.1).abs() < self.gap.1 * 17 / 20 }
    /// 비율로 적은 영역을 작업 영역 안의 화면 px로 바꾼다
    fn area(&self, a: Area) -> Rect {
        let (f, w) = (self.full, self.rooms[0]);
        let x = |v: f64| f.0 + (v.clamp(0.0, 1.0) * f.2 as f64).round() as i32; let y = |v: f64| f.1 + (v.clamp(0.0, 1.0) * f.3 as f64).round() as i32;
        let (l, t, r, b) = (x(a.x).max(w.0), y(a.y).max(w.1), x(a.x + a.w).min(w.0 + w.2), y(a.y + a.h).min(w.1 + w.3));
        (l, t, (r - l).max(0), (b - t).max(0))
    }
}

/// 고정할 것, 묶음, 그대로 둘 것, 넘친 것 순서로 놓는다. 아이콘을 하나도 잃지 않는다
pub fn lay(items: &[Item], w: &Wish, g: &Ground) -> Layout {
    let free = |used: &[(i32, i32)], p: (i32, i32)| !used.iter().any(|u| g.hit(*u, p));
    let (mut used, mut out, mut done) = (Vec::<(i32, i32)>::new(), Vec::<Item>::new(), HashSet::<usize>::new());
    let mut counts = vec![]; let mut over = vec![];
    if g.rooms.is_empty() || g.gap.0 <= 0 || g.gap.1 <= 0 { return Layout { items: items.to_vec(), counts, pinned: 0 }; }
    let room = g.rooms[0]; let main = g.cells(room, false);
    for p in &w.pins {
        let n = p.name.trim().to_lowercase();
        let Some(i) = items.iter().enumerate().position(|(k, i)| !done.contains(&k) && (token(&i.path) == Some(n.as_str()) || !i.path.starts_with("::") && (name(&i.path) == n || Path::new(&name(&i.path)).file_stem().is_some_and(|s| s.to_string_lossy() == n)))) else { continue };
        let k = SPOTS.iter().position(|s| *s == p.spot).unwrap_or(0) as i32;
        let t = (room.0 + (room.2 - g.icon) * (k % 3) / 2, room.1 + (room.3 - g.gap.1) * (k / 3) / 2);
        let Some(c) = main.iter().flatten().filter(|c| free(&used, **c)).min_by_key(|c| ((c.0 - t.0) as i64).pow(2) + ((c.1 - t.1) as i64).pow(2)) else { continue };
        used.push(*c); done.insert(i); out.push(Item { path: items[i].path.clone(), x: c.0, y: c.1 });
    }
    let pinned = out.len();
    let named: HashSet<&str> = w.groups.iter().map(|x| x.what.as_str()).filter(|x| *x != "rest").collect();
    // 같은 영역을 잇달아 쓰는 묶음은 앞 묶음 다음부터 채운다
    let mut last: Option<(Area, bool, usize)> = None;
    for (n, gr) in w.groups.iter().enumerate() {
        let mut mine: Vec<(Key, usize)> = items.iter().enumerate().filter(|(k, i)| !done.contains(k) && (gr.what == what(&i.path) || gr.what == "rest" && !named.contains(what(&i.path)))).map(|(k, i)| (key(&i.path, &w.sort), k)).collect();
        mine.sort(); let by_rows = gr.flow == "rows"; let whole = gr.area.x <= 0.0 && gr.area.y <= 0.0 && gr.area.x + gr.area.w >= 1.0 && gr.area.y + gr.area.h >= 1.0;
        let mut grid = g.cells(g.area(gr.area), !g.snap && !whole);
        if !by_rows { let c = grid.first().map_or(0, Vec::len); grid = (0..c).map(|c| grid.iter().map(|r| r[c]).collect()).collect(); }
        let line = grid.first().map_or(1, Vec::len).max(1); let cells: Vec<_> = grid.into_iter().flatten().collect();
        let mut at = last.filter(|l| l.0 == gr.area && l.1 == by_rows).map_or(0, |l| l.2);
        if at % line > 0 && counts.last().is_some_and(|c: &Count| c.placed > 2) {
            // 뒤에 올 묶음까지 새 줄에서 시작할 자리가 있을 때만 줄을 바꾼다
            let rest: usize = w.groups[n..].iter().filter(|x| x.area == gr.area).map(|x| items.iter().enumerate().filter(|(k, i)| !done.contains(k) && (x.what == what(&i.path) || x.what == "rest" && !named.contains(what(&i.path)))).count().div_ceil(line) * line).sum();
            if at.div_ceil(line) * line + rest <= cells.len() { at = at.div_ceil(line) * line; }
        }
        let mut c = Count { what: gr.what.clone(), all: mine.len(), placed: 0 };
        for (_, k) in mine {
            done.insert(k);
            while at < cells.len() && !free(&used, cells[at]) { at += 1; }
            if at >= cells.len() { over.push(k); continue; }
            used.push(cells[at]); out.push(Item { path: items[k].path.clone(), x: cells[at].0, y: cells[at].1 }); at += 1; c.placed += 1;
        }
        last = Some((gr.area, by_rows, at)); counts.push(c);
    }
    let columns = |r: Rect| { let v = g.cells(r, false); (0..v.first().map_or(0, Vec::len)).flat_map(|c| v.iter().map(move |r| r[c]).collect::<Vec<_>>()).collect::<Vec<_>>() };
    let every: Vec<_> = g.rooms.iter().flat_map(|r| columns(*r)).collect();
    // 말하지 않은 아이콘은 그 자리에 둔다. 겹치면 가장 가까운 빈 칸으로 비킨다
    let mut push = vec![];
    for (k, i) in items.iter().enumerate().filter(|(k, _)| !done.contains(k)) { if free(&used, (i.x, i.y)) { used.push((i.x, i.y)); out.push(i.clone()); } else { push.push(k); } }
    for (k, near) in push.into_iter().map(|k| (k, true)).chain(over.into_iter().map(|k| (k, false))) {
        let i = &items[k]; let mut open = every.iter().copied().filter(|c| free(&used, *c));
        let c = if near { open.min_by_key(|c| ((c.0 - i.x) as i64).pow(2) + ((c.1 - i.y) as i64).pow(2)) } else { open.next() }.unwrap_or((i.x, i.y));
        used.push(c); out.push(Item { path: i.path.clone(), x: c.0, y: c.1 });
    }
    Layout { items: out, counts, pinned }
}

/// 배열 하나를 칸의 자리로 바꾼다. n은 종류마다의 파일 수다. 화면에 들어가지 않으면 None
fn shape(n: &[usize], kind: u8, cols: usize, rows: usize) -> Option<(usize, usize, Vec<(usize, usize)>)> {
    let (all, most) = (n.iter().sum::<usize>(), n.iter().copied().max()?); if all == 0 || cols == 0 || rows == 0 { return None; }
    // 칸은 세로가 더 길다. 정사각형에서 먼 만큼과 빈칸 수를 더해 적은 것을 고른다
    let far = |w: usize, h: usize| (w * 4).abs_diff(h * 5); let whole = |w: usize| { let h = all.div_ceil(w); (h <= rows).then_some((w, h)) };
    // 종류마다 줄을 나눈다. long은 한 줄의 길이, 돌려주는 수는 줄의 수다. 많은 종류만 여러 줄로 접는다
    let split = |max: usize, lines: usize, wide: bool| { let from = if most <= 6 { most.min(max) } else { 1 }; (from..=most.min(max)).map(|l| (l, n.iter().map(|k| k.div_ceil(l)).sum::<usize>())).filter(|x| x.1 <= lines).min_by_key(|x| if wide { far(x.0, x.1) } else { far(x.1, x.0) }) };
    let lines = |l: usize| { let (mut v, mut at) = (vec![], 0); for k in n { v.extend((0..*k).map(|i| (i % l, at + i / l))); at += k.div_ceil(l); } v }; let turn = |v: Vec<(usize, usize)>| v.into_iter().map(|p| (p.1, p.0)).collect::<Vec<_>>();
    Some(match kind {
        1 => { let (l, m) = split(cols, rows, true)?; (l, m, lines(l)) }
        2 => { let (l, m) = split(rows, cols, false)?; (m, l, turn(lines(l))) }
        3 => { let (w, h) = whole(all.min(cols))?; (w, h, (0..all).map(|i| (i % w, i / w)).collect()) }
        4 => { let h = all.min(rows); let w = all.div_ceil(h); if w > cols { return None; } (w, h, (0..all).map(|i| (i / h, i % h)).collect()) }
        _ => { let (w, h) = (1..=all.min(cols)).filter_map(whole).min_by_key(|x| far(x.0, x.1) + (x.0 * x.1 - all) * 6)?; (w, h, (0..all).map(|i| (i % w, i / w)).collect()) }
    })
}

/// 파일을 종류마다 한 줄씩 모은다. 다른 아이콘은 건드리지 않는다. mine은 소문자 경로와 종류다
/// 자리를 정하지 않았으면 화면의 빈 쪽 가장자리를 고른다
pub fn gather(items: &[Item], w: &Wish, g: &Ground, mine: &HashMap<String, &'static str>, at: &Places) -> Layout {
    let only: HashSet<String> = w.pins.iter().map(|p| p.name.to_lowercase()).collect(); let go = |k: usize| only.is_empty() || only.contains(&name(&items[k].path));
    let mut my: Vec<(usize, Key, usize)> = items.iter().enumerate().filter_map(|(k, i)| { let s = mine.get(&i.path.to_lowercase())?; Some((tidy::SORTS.iter().position(|x| x == s)?, key(&i.path, "name"), k)) }).collect(); my.sort();
    let mut sets: Vec<(&'static str, Vec<usize>)> = vec![]; for (s, _, k) in &my { match sets.last_mut() { Some(l) if l.0 == tidy::SORTS[*s] => l.1.push(*k), _ => sets.push((tidy::SORTS[*s], vec![*k])) } }
    let mut counts: Vec<Count> = sets.iter().map(|s| Count { what: s.0.into(), all: s.1.len(), placed: s.1.iter().filter(|k| !go(**k)).count() }).collect();
    let mut out = items.to_vec(); let grid = match g.rooms.first() { Some(r) if g.gap.0 > 0 && g.gap.1 > 0 => g.cells(*r, false), _ => vec![] };
    let (rows, cols) = (grid.len(), grid.first().map_or(0, Vec::len)); if my.is_empty() || cols == 0 { return Layout { items: out, counts, pinned: 0 }; }
    let ours: HashSet<usize> = my.iter().map(|m| m.2).collect(); let others: Vec<(i32, i32)> = items.iter().enumerate().filter(|(k, _)| !ours.contains(k)).map(|(_, i)| (i.x, i.y)).collect();
    let free = |used: &[(i32, i32)], p: (i32, i32)| !used.iter().any(|u| g.hit(*u, p));
    let stay: Vec<(i32, i32)> = my.iter().filter(|m| !go(m.2)).map(|m| (items[m.2].x, items[m.2].y)).collect();
    let mut used = others.clone(); used.extend(&stay);
    // 이미 모아 둔 같은 종류가 있으면 새 파일은 그 줄에 잇는다
    let mut todo: Vec<Vec<usize>> = sets.iter().map(|s| s.1.iter().copied().filter(|k| go(*k)).collect()).collect();
    for (n, s) in sets.iter().enumerate() {
        let kin: Vec<_> = s.1.iter().filter(|k| !go(**k)).map(|k| (items[*k].x, items[*k].y)).collect(); if kin.is_empty() { continue; }
        for k in std::mem::take(&mut todo[n]) {
            let far = |c: &(i32, i32)| kin.iter().map(|q| ((c.0 - q.0).abs() / g.gap.0.max(1)) as i64 * 1000 + ((c.1 - q.1).abs() / g.gap.1.max(1)) as i64 * 2 + (c.1 < q.1) as i64).min();
            let Some(p) = grid.iter().flatten().copied().filter(|p| free(&used, *p)).min_by_key(far) else { continue }; used.push(p); (out[k].x, out[k].y) = p; counts[n].placed += 1;
        }
    }
    // 누른 자리에서 가까운 칸
    let cell = |a: (f64, f64)| { let (x, y) = (g.full.0 as f64 + a.0 * g.full.2 as f64, g.full.1 as f64 + a.1 * g.full.3 as f64); let near = |v: f64, n: usize, f: &dyn Fn(usize) -> i32| (0..n).min_by_key(|i| (v - (f(*i) + g.icon / 2) as f64).abs() as i64).unwrap_or(0); (near(x, cols, &|c| grid[0][c].0), near(y, rows, &|r| grid[r][0].1)) };
    let pour = |used: &mut Vec<(i32, i32)>, out: &mut Vec<Item>, counts: &mut Vec<Count>, list: &[usize], line: &[usize], top: usize, width: usize| {
        let tall = rows - top; let split = list.iter().map(|n| todo[*n].len().div_ceil(tall)).sum::<usize>() <= width; let mut i = 0usize; let mut late = vec![];
        for n in list {
            if split { i = i.div_ceil(tall) * tall; }
            for k in &todo[*n] {
                while i < line.len() * tall && !free(used, grid[top + i % tall][line[i / tall]]) { i += 1; }
                if i >= line.len() * tall { late.push((*n, *k)); continue; }
                let p = grid[top + i % tall][line[i / tall]]; i += 1; used.push(p); (out[*k].x, out[*k].y) = p; counts[*n].placed += 1;
            }
        }
        let first = grid[top][line[0]];
        for (n, k) in late { let Some(p) = grid.iter().flatten().copied().filter(|p| free(used, *p)).min_by_key(|p| ((p.0 - first.0) as i64).pow(2) + ((p.1 - first.1) as i64).pow(2)) else { continue }; used.push(p); (out[k].x, out[k].y) = p; counts[n].placed += 1; }
    };
    // 누른 자리에서 가장 가까운 곳 가운데 배열이 통째로 들어가는 곳에 놓는다. 다른 아이콘에 걸려 모양이 깨지지 않는다
    let block = |used: &mut Vec<(i32, i32)>, out: &mut Vec<Item>, counts: &mut Vec<Count>, list: &[usize], a: (f64, f64, u8)| {
        let list: Vec<usize> = list.iter().copied().filter(|n| !todo[*n].is_empty()).collect(); if list.is_empty() { return true; }
        let open: Vec<Vec<bool>> = grid.iter().map(|r| r.iter().map(|p| free(used, *p)).collect()).collect(); let (c, r) = cell((a.0, a.1));
        let Some((w, h, slots)) = shape(&list.iter().map(|n| todo[*n].len()).collect::<Vec<_>>(), a.2, cols, rows) else { return false };
        let spot = (0..=rows - h).flat_map(|y| (0..=cols - w).map(move |x| (x, y))).filter(|(x, y)| slots.iter().all(|s| open[y + s.1][x + s.0])).min_by_key(|(x, y)| { let d = |v: usize, l: usize, to: usize, g: i32| ((2 * v + l - 1) as i64 - 2 * to as i64) * g as i64; d(*x, w, c, g.gap.0).pow(2) + d(*y, h, r, g.gap.1).pow(2) });
        let Some((x, y)) = spot else { return false };
        for ((n, k), s) in list.iter().flat_map(|n| todo[*n].iter().map(move |k| (*n, *k))).zip(&slots) { let p = grid[y + s.1][x + s.0]; used.push(p); (out[k].x, out[k].y) = p; counts[n].placed += 1; }
        true
    };
    // 화면 아래쪽을 눌러도 석 줄은 쓸 수 있게 올린다. 가까운 화면 끝의 반대쪽으로 늘어놓는다
    let from = |a: (f64, f64), most: usize| { let (c, r) = cell(a); let line: Vec<usize> = if c * 2 <= cols { (c..cols).collect() } else { (0..=c).rev().collect() }; (line, r.min(rows - most.clamp(1, 3).min(rows))) };
    let (own, rest): (Vec<usize>, Vec<usize>) = (0..sets.len()).partition(|n| at.contains_key(sets[*n].0));
    for n in own { let a = at[sets[n].0]; if block(&mut used, &mut out, &mut counts, &[n], a) { continue; } let (line, top) = from((a.0, a.1), sets[n].1.len()); let w = line.len(); pour(&mut used, &mut out, &mut counts, &[n], &line, top, w); }
    let rest: Vec<usize> = rest.into_iter().filter(|n| sets[*n].1.iter().any(|k| go(*k))).collect(); if rest.is_empty() { return Layout { items: out, counts, pinned: 0 }; }
    if let Some(a) = at.get(ALL) { if block(&mut used, &mut out, &mut counts, &rest, *a) { return Layout { items: out, counts, pinned: 0 }; } let (line, top) = from((a.0, a.1), rest.iter().map(|n| sets[*n].1.len()).max().unwrap_or(1)); let w = line.len(); pour(&mut used, &mut out, &mut counts, &rest, &line, top, w); return Layout { items: out, counts, pinned: 0 }; }
    // 통째로 빈 세로줄이 이어진 곳을 찾는다. 화면 끝에 닿은 곳, 넓은 곳, 오른쪽 순서로 고른다
    let clear = |n: usize| grid.iter().all(|r| free(&others, r[n])); let half = |r: std::ops::Range<usize>| r.flat_map(|n| grid.iter().map(move |r| r[n])).filter(|p| free(&others, *p)).count();
    let spans = |need: usize| { let (mut runs, mut a) = (vec![], 0); while a < cols { let mut b = a; while b < cols && clear(b) { b += 1; } if b - a >= need { runs.push((a == 0 || b == cols, b - a, b, a)); } a = b.max(a) + 1; } runs.into_iter().max() };
    let best = spans(rest.iter().map(|n| sets[*n].1.len().div_ceil(rows)).sum::<usize>().clamp(1, cols)).or_else(|| spans(rest.iter().map(|n| sets[*n].1.len()).sum::<usize>().div_ceil(rows).clamp(1, cols)));
    let right = best.map_or_else(|| half(cols.div_ceil(2)..cols) >= half(0..cols / 2), |r| r.2 == cols || r.3 != 0 && r.2 + r.3 >= cols); let (a, b) = best.map_or((0, cols), |r| (r.3, r.2));
    let mut line: Vec<usize> = (a..b).collect(); if right { line.reverse(); } line.sort_by_key(|n| stay.iter().any(|p| (p.0 - grid[0][*n].0).abs() < g.gap.0 / 2));
    let w = line.len(); pour(&mut used, &mut out, &mut counts, &rest, &line, 0, w); Layout { items: out, counts, pinned: 0 }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn ground(snap: bool) -> Ground { Ground { full: (0, 0, 2880, 1800), rooms: vec![(0, 0, 2880, 1704), (310, -2880, 2560, 1392)], gap: (150, 188), icon: 96, base: (27, 4), snap } }
    const BIN: &str = "::{645FF040-5081-101B-9F08-00AA002F954E}";
    fn desk(files: usize) -> Vec<Item> {
        let mut v: Vec<_> = (0..files).map(|i| Item { path: format!("C:\\없음\\{}.png", files - i), x: 27 + (i as i32 / 9) * 150, y: 4 + (i as i32 % 9) * 188 }).collect();
        v.extend((0..20).map(|i| Item { path: format!("C:\\없음\\앱{i}.lnk"), x: 2000, y: 4 + i * 10 })); v.push(Item { path: BIN.into(), x: 27, y: 4 }); v
    }
    fn apart(l: &Layout, n: usize, g: &Ground) {
        assert_eq!(l.items.len(), n); let names: HashSet<_> = l.items.iter().map(|i| &i.path).collect(); assert_eq!(names.len(), n);
        for (k, a) in l.items.iter().enumerate() { for b in &l.items[k + 1..] { assert!(!g.hit((a.x, a.y), (b.x, b.y)), "{a:?} {b:?}"); } }
        for i in &l.items { assert!(g.rooms.iter().any(|r| i.x >= r.0 && i.y >= r.1 && i.x + g.icon <= r.0 + r.2 && i.y + g.icon <= r.1 + r.3), "{i:?}"); }
    }
    fn find<'a>(l: &'a Layout, s: &str) -> &'a Item { l.items.iter().find(|i| i.path.contains(s)).unwrap() }
    #[test] fn bin_goes_to_the_corner_and_files_into_the_window() {
        for snap in [false, true] {
            let (g, d) = (ground(snap), desk(40)); let a = Area { x: 0.387, y: 0.231, w: 0.231, h: 0.48 };
            let w = Wish { sort: "name".into(), groups: vec![Group { what: "files".into(), area: a, flow: "rows".into() }], pins: vec![Pin { name: "recycle_bin".into(), spot: "bottom_right".into() }] }.clean().unwrap();
            let l = lay(&d, &w, &g); apart(&l, d.len(), &g); assert_eq!(l.pinned, 1);
            let b = find(&l, "645FF040"); assert!(b.x > 2600 && b.y > 1400, "{b:?}");
            let r = g.area(a); let c = &l.counts[0]; assert!(c.all == 40 && (12..=20).contains(&c.placed), "{c:?}");
            let one = l.items.iter().find(|i| i.path.ends_with("\\1.png")).unwrap(); let two = l.items.iter().find(|i| i.path.ends_with("\\2.png")).unwrap();
            assert!(one.x >= r.0 && one.y >= r.1 && two.x == one.x + 150 && two.y == one.y);
            assert_eq!(l.items.iter().filter(|i| i.path.ends_with(".png") && i.x >= r.0 && i.x + 96 <= r.0 + r.2 && i.y >= r.1 && i.y + 96 <= r.1 + r.3).count(), c.placed);
        }
    }
    #[test] fn usual_order_and_overflow() {
        let g = ground(true); let d = desk(60); let l = lay(&d, &Wish::usual(), &g); apart(&l, d.len(), &g);
        let b = find(&l, "645FF040"); assert_eq!((b.x, b.y), (27, 4)); assert!(find(&l, "앱0.lnk").x < l.items.iter().find(|i| i.path.ends_with("\\1.png")).unwrap().x);
        let d = desk(200); let l = lay(&d, &Wish::usual(), &g); apart(&l, d.len(), &g); assert!(l.items.iter().any(|i| i.y < 0)); // 넘치면 보조 모니터로 간다
    }
    fn kinds(d: &[Item], has: &str) -> HashMap<String, &'static str> { d.iter().filter(|i| i.path.contains(has)).map(|i| (i.path.to_lowercase(), tidy::sort(Path::new(&i.path)))).collect() }
    fn still(l: &Layout, d: &[Item], m: &HashMap<String, &'static str>) -> bool { l.items.iter().zip(d).filter(|(a, _)| !m.contains_key(&a.path.to_lowercase())).all(|(a, b)| (a.x, a.y) == (b.x, b.y)) }
    #[test] fn each_kind_gets_its_own_line() {
        for snap in [false, true] {
            let g = ground(snap); let mut d = desk(9); d.extend(["새나.xlsx", "새가.pdf", "새다.hwpx", "새나.pdf"].iter().enumerate().map(|(k, n)| Item { path: format!("C:\\없음\\{n}"), x: 777 + k as i32 * 300, y: 4 + 188 * (k as i32 + 1) }));
            let m = kinds(&d, "새"); let l = gather(&d, &Wish::kinds(&[]), &g, &m, &Places::new()); assert!(still(&l, &d, &m)); assert_eq!(l.counts.iter().map(|c| (c.what.as_str(), c.placed)).collect::<Vec<_>>(), [("PDF", 2), ("한글", 1), ("엑셀", 1)]);
            let at = |s: &str| { let i = find(&l, s); (i.x, i.y) }; assert!(at("새가.pdf").0 == at("새나.pdf").0 && at("새나.pdf").1 == at("새가.pdf").1 + 188); let top = at("새가.pdf").1; assert!(at("새다").1 == top && at("새나.xlsx").1 == top && at("새다").0 != at("새가.pdf").0 && at("새다").0 != at("새나.xlsx").0);
        }
    }
    #[test] fn files_go_where_you_click() {
        let g = ground(true); let d: Vec<_> = ["새1.pdf", "새2.pdf", "새1.xlsx", "새1.png"].iter().enumerate().map(|(k, n)| Item { path: format!("C:\\없음\\{n}"), x: 27 + k as i32 * 150, y: 4 }).chain([Item { path: "C:\\없음\\앱.lnk".into(), x: 1227, y: 756 }]).collect(); let m = kinds(&d, "새");
        let go = |at: &Places| { let l = gather(&d, &Wish::kinds(&[]), &g, &m, at); apart(&l, d.len(), &g); assert!(still(&l, &d, &m)); l };
        let all = Places::from([(ALL.into(), (0.44, 0.45, 0))]); let l = go(&all); let a = find(&l, "새1.pdf"); assert!((a.x - 1227).abs() <= 300 && (a.y - 756).abs() <= 376, "{a:?}");
        // 한 종류만 다른 곳에 둔다
        let mut two = all.clone(); two.insert("엑셀".into(), (0.99, 0.99, 0)); let l = go(&two); let (x, p) = (find(&l, "xlsx"), find(&l, "새1.pdf")); assert!(x.x > 2500 && x.y > 1300 && p.x < 1500, "{x:?} {p:?}");
        for x in [0.0, 0.3, 0.7, 1.0] { for y in [0.0, 0.5, 1.0] { for s in 0..SHAPES { go(&Places::from([(ALL.into(), (x, y, s))])); } } }
        // 파일이 많아도 잃거나 겹치지 않는다
        let many = desk(120); let many: Vec<_> = many.into_iter().filter(|i| i.path.ends_with(".png")).collect(); let m = kinds(&many, ".png"); apart(&gather(&many, &Wish::kinds(&[]), &g, &m, &Places::from([(ALL.into(), (0.5, 0.9, 0))])), 120, &g);
    }
    #[test] fn shapes_stay_whole() {
        let s = |n: &[usize], k| shape(n, k, 19, 9).unwrap(); let size = |n: &[usize], k| { let x = s(n, k); (x.0, x.1) };
        assert_eq!((0..SHAPES).map(|k| size(&[2, 1, 1, 1], k)).collect::<Vec<_>>(), [(3, 2), (2, 4), (4, 2), (5, 1), (1, 5)]); assert_eq!((size(&[2, 1], 0), size(&[4], 0), size(&[6], 0), size(&[3, 5], 0)), ((3, 1), (2, 2), (3, 2), (4, 2)));
        for n in [vec![1], vec![2, 1], vec![30, 1, 4], vec![7; 6], vec![150], vec![1; 12]] { for k in 0..SHAPES { if let Some((w, h, v)) = shape(&n, k, 19, 9) { assert!(w <= 19 && h <= 9 && v.len() == n.iter().sum::<usize>() && v.iter().all(|p| p.0 < w && p.1 < h) && v.iter().collect::<HashSet<_>>().len() == v.len(), "{n:?} {k}"); } } }
        // 가운데에 폴더가 모여 있어도 모양이 깨지지 않는다
        for snap in [false, true] {
            let g = ground(snap); let mut d: Vec<_> = (0..25).map(|i| Item { path: format!("C:\\없음\\옛{i}"), x: 1077 + (i % 5) * 150, y: 380 + (i / 5) * 188 }).collect(); d.extend(["새1.pdf", "새2.pdf", "새1.xlsx", "새1.hwpx", "새1.mp4"].iter().enumerate().map(|(k, n)| Item { path: format!("C:\\없음\\{n}"), x: 27 + k as i32 * 150, y: 4 })); let m = kinds(&d, "새");
            for k in 0..SHAPES { let l = gather(&d, &Wish::kinds(&[]), &g, &m, &Places::from([(ALL.into(), (0.5, 0.5, k))])); apart(&l, d.len(), &g); assert!(still(&l, &d, &m)); let v: Vec<_> = l.items.iter().filter(|i| i.path.contains("새")).collect(); let span = |f: &dyn Fn(&&Item) -> i32, g: i32| (v.iter().map(|i| f(i)).max().unwrap() - v.iter().map(|i| f(i)).min().unwrap()) / g + 1; assert_eq!((span(&|i| i.x, 150) as usize, span(&|i| i.y, 188) as usize), size(&[2, 1, 1, 1], k), "{k} {v:?}"); }
        }
    }
    #[test] fn files_go_to_the_empty_side() {
        let g = ground(true); let row = 1704 / 188; let mut d: Vec<_> = (0..30).map(|i| Item { path: format!("C:\\없음\\옛{i}"), x: 27 + (i / row) * 150, y: 4 + (i % row) * 188 }).collect(); let none = Places::new();
        d.extend((0..12).map(|i| Item { path: format!("C:\\없음\\새{i}.png"), x: 27 + ((30 + i) / row) * 150, y: 4 + ((30 + i) % row) * 188 })); let m = kinds(&d, "새");
        let l = gather(&d, &Wish::kinds(&[]), &g, &m, &none); apart(&l, d.len(), &g); assert_eq!((l.counts[0].all, l.counts[0].placed), (12, 12)); assert!(still(&l, &d, &m) && l.items.iter().filter(|i| i.path.contains("새")).all(|i| i.x > 2400));
        // 다시 해도 그대로고, 하나가 늘면 그 하나만 같은 종류 옆으로 간다
        let again = gather(&l.items, &Wish::kinds(&[]), &g, &m, &none); assert!(again.items.iter().zip(&l.items).all(|(a, b)| (a.x, a.y) == (b.x, b.y)));
        let mut more = l.items.clone(); more.push(Item { path: "C:\\없음\\새것.png".into(), x: 1377, y: 4 }); more.push(Item { path: "C:\\없음\\새것.pdf".into(), x: 1527, y: 4 }); let m2 = kinds(&more, "새");
        let one = gather(&more, &Wish::kinds(&["새것.png".into(), "새것.pdf".into()]), &g, &m2, &none); apart(&one, more.len(), &g); assert_eq!(one.items.iter().zip(&more).filter(|(a, b)| (a.x, a.y) != (b.x, b.y)).count(), 2);
        let (a, b) = (find(&one, "새것.png"), find(&one, "새것.pdf")); assert!(a.x > 2400 && b.x > 2000 && one.items.iter().filter(|i| i.x == b.x).count() == 1, "{a:?} {b:?}");
        // 오른쪽이 차 있으면 왼쪽에 모은다. 빈 줄이 없어도 겹치지 않는다
        let flip: Vec<_> = d.iter().map(|i| Item { x: 2577 - (i.x - 27), ..i.clone() }).collect(); let l = gather(&flip, &Wish::kinds(&[]), &g, &m, &none); apart(&l, d.len(), &g); assert!(l.items.iter().filter(|i| i.path.contains("새")).all(|i| i.x < 400));
        let mut full: Vec<_> = (0..18).map(|c| Item { path: format!("C:\\없음\\옛{c}"), x: 27 + c * 150, y: 380 }).collect(); full.push(Item { path: "C:\\없음\\새.png".into(), x: 777, y: 1132 }); let l = gather(&full, &Wish::kinds(&[]), &g, &kinds(&full, "새"), &none); apart(&l, full.len(), &g);
        assert!(!Wish { groups: vec![Group { what: "files".into(), area: Area::default(), flow: String::new() }], ..Wish::kinds(&[]) }.clean().unwrap().is_kinds());
    }
    #[test] fn others_stay() {
        let g = ground(false); let d = vec![Item { path: BIN.into(), x: 27, y: 4 }, Item { path: "C:\\없음\\a.png".into(), x: 777, y: 384 }];
        let l = lay(&d, &Wish { pins: vec![Pin { name: "recycle_bin".into(), spot: "top_right".into() }], ..Wish::default() }, &g); let a = find(&l, "a.png"); assert_eq!((a.x, a.y), (777, 384));
        assert!(Wish { groups: vec![Group { what: "x".into(), area: Area::default(), flow: String::new() }], ..Wish::default() }.clean().is_none());
        assert!(Wish { pins: vec![Pin { name: "a".into(), spot: "밖".into() }], ..Wish::default() }.clean().is_none());
        assert!(natural("2.png") < natural("10.png"));
    }
}
