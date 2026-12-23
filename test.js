// 実行: osascript -l JavaScript test.js（macOS 標準だけで動く。このフォルダで実行する）
ObjC.import("Foundation");
function read(path) {
  return $.NSString.stringWithContentsOfFileEncodingError(path, $.NSUTF8StringEncoding, null).js;
}
(0, eval)(read("core.js"));

var failures = [], count = 0;
function check(name, actual, expected) {
  count++;
  var a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a !== e) failures.push(name + ": " + a + " ≠ " + e);
}
// 北緯 36 度で、東へ x m・北へ y m の点
var K = 111320, KX = K * Math.cos((36 * Math.PI) / 180);
function at(x, y) { return [36 + y / K, 139.5 + x / KX]; }
function shop(x, y, name) { return at(x, y).concat([name, ""]); }
function labels(points, stores, o) {
  o = o || {};
  return Konbini.findShops(points, stores, { distance: o.distance || 300, everyKm: o.everyKm || 0, majorOnly: o.majorOnly !== false })
    .shops.map(function (s) { return s.label; });
}

var east = [at(0, 0), at(10000, 0)];
check("東へ進むと北側は左", labels(east, [shop(1000, 250, "セブン-イレブン")]), ["セブン左250m"]);
check("東へ進むと南側は右", labels(east, [shop(1000, -100, "FamillyMart")]), ["ファミマ右100m"]);
check("距離の内側だけ", labels(east, [shop(1000, 290, "ローソン"), shop(2000, 310, "ローソン")]), ["ローソン左290m"]);
check("距離を広げると増える", labels(east, [shop(1000, 290, "ローソン"), shop(2000, 310, "ローソン")], { distance: 500 }).length, 2);
check("通る順に並ぶ", labels(east, [shop(5000, 50, "ローソン"), shop(1000, 50, "ミニストップ")]), ["ミニスト左50m", "ローソン左50m"]);
check("同じ店の二重登録は 1 件", labels(east, [shop(1000, 50, "ファミリーマート"), shop(1010, 55, "FamilyMart")]).length, 1);
check("近くの別チェーンは残す", labels(east, [shop(1000, 50, "ファミリーマート"), shop(1010, 55, "ローソン")]).length, 2);
check("5km ごとに一番近い 1 件", labels(east, [shop(1000, 200, "ローソン"), shop(3000, 50, "セブン"), shop(7000, 90, "ローソン")], { everyKm: 5 }), ["セブン左50m", "ローソン左90m"]);
check("7-11 とポプラも大手", labels(east, [shop(1000, 50, "7-11"), shop(2000, 50, "ポプラ")]), ["セブン左50m", "ポプラ左50m"]);
check("大手だけ", labels(east, [shop(1000, 50, "山田商店")]), []);
check("大手以外も含める", labels(east, [shop(1000, 50, "とても長い名前の商店")], { majorOnly: false }), ["とても長い左50m"]);
check("往復の道は左右を書かない", labels([at(0, 0), at(5000, 0), at(0, 5)], [shop(1000, 100, "ローソン")]), ["ローソン100m"]);

var gpx = '<?xml version="1.0"?>\n<gpx>\n <metadata/>\n <trk><trkseg>\n<trkpt lat="36" lon="139.5"><ele>1</ele></trkpt><trkpt lon=\'139.6\' lat=\'36\'/>\n</trkseg></trk>\n</gpx>';
check("属性の順番が違っても読める", Konbini.parseTrack(gpx), [[36, 139.5], [36, 139.6]]);
var out = Konbini.insertWaypoints(gpx, [{ lat: 36, lon: 139.5, label: "A&B<", along: 1200, fullName: "x" }]);
check("wpt を抜くと元と完全に同じ", out.replace(/  <wpt[\s\S]*?<\/wpt>\n/g, "") === gpx, true);
check("記号を安全にする", out.indexOf("<name>A&amp;B&lt;</name>") > 0, true);
check("wpt は trk より前", out.indexOf("<wpt") < out.indexOf("<trk>"), true);
var message = "";
try { Konbini.parseTrack("<gpx></gpx>"); } catch (e) { message = e.message; }
check("線がないファイルは説明を出す", /trkpt/.test(message), true);
check("範囲外を見つける", [Konbini.outsideArea(east, [35, 139, 37, 141]), Konbini.outsideArea(east, [35, 139, 35.5, 141])], [false, true]);

if (failures.length) throw new Error("\n" + failures.join("\n"));
"OK " + count + " 件";
