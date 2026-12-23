// GPX にコンビニのウェイポイントを埋め込む処理。画面（index.html）とテスト（test.js）から使う。
var Konbini = (function () {
  "use strict";

  var M_PER_DEG = 111320;
  // [表記ゆれを拾うパターン, BiNavi に出す短い名前]
  var BRANDS = [
    [/セブン|7-?\s?eleven|seven|7-11/i, "セブン"],
    [/ファミリ|ファミマ|fami/i, "ファミマ"],
    [/ローソン|lawson/i, "ローソン"],
    [/ミニストップ|mini\s?stop/i, "ミニスト"],
    [/デイリー|daily/i, "デイリー"],
    [/セイコー|seico/i, "セイコー"],
    [/new\s?days/i, "NewDays"],
    [/ポプラ/, "ポプラ"],
    [/スリーエフ/, "スリーエフ"],
  ];

  function shortBrand(name) {
    for (var i = 0; i < BRANDS.length; i++) if (BRANDS[i][0].test(name)) return BRANDS[i][1];
    return null;
  }

  function parseTrack(gpx) {
    var points = [];
    var tag = /<trkpt\b([^>]*)>/g;
    var m;
    while ((m = tag.exec(gpx))) {
      var lat = /\blat\s*=\s*["']([^"']+)["']/.exec(m[1]);
      var lon = /\blon\s*=\s*["']([^"']+)["']/.exec(m[1]);
      if (lat && lon) points.push([Number(lat[1]), Number(lon[1])]);
    }
    if (points.length < 2) throw new Error("ルートの線（trkpt）が見つかりません。Strava の「GPX をエクスポート」のファイルを選んでください。");
    return points;
  }

  // 緯度経度を、ルートの真ん中を基準にしたメートルの平面に直す
  function projector(points) {
    var lats = points.map(function (p) { return p[0]; });
    var mid = (Math.min.apply(null, lats) + Math.max.apply(null, lats)) / 2;
    var kx = M_PER_DEG * Math.cos((mid * Math.PI) / 180);
    return function (lat, lon) { return [lon * kx, lat * M_PER_DEG]; };
  }

  function buildRoute(points) {
    var project = projector(points);
    var xy = points.map(function (p) { return project(p[0], p[1]); });
    var along = [0];
    for (var i = 1; i < xy.length; i++) {
      along.push(along[i - 1] + Math.hypot(xy[i][0] - xy[i - 1][0], xy[i][1] - xy[i - 1][1]));
    }
    return { project: project, xy: xy, along: along, length: along[along.length - 1] };
  }

  function isWithin(xy, x, y, limit) {
    var limit2 = limit * limit;
    for (var i = 1; i < xy.length; i++) {
      var ax = xy[i - 1][0], ay = xy[i - 1][1], bx = xy[i][0], by = xy[i][1];
      if ((x < ax - limit && x < bx - limit) || (x > ax + limit && x > bx + limit)) continue;
      if ((y < ay - limit && y < by - limit) || (y > ay + limit && y > by + limit)) continue;
      var dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
      var t = len2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len2)) : 0;
      var ex = x - ax - t * dx, ey = y - ay - t * dy;
      if (ex * ex + ey * ey <= limit2) return true;
    }
    return false;
  }

  // 店から見たルートの最寄り。side は進行方向の左が "左"。
  // 往復などで同じ道を逆向きにも通り、左右が決められないときは side を "" にする。
  // limit より遠い店は null（大半の店がここで落ちるので、軽い計算だけで済ませる）
  function nearest(route, x, y, limit) {
    if (!isWithin(route.xy, x, y, limit)) return null;
    var best = null;
    var hits = [];
    for (var i = 1; i < route.xy.length; i++) {
      var a = route.xy[i - 1], b = route.xy[i];
      var dx = b[0] - a[0], dy = b[1] - a[1];
      var len2 = dx * dx + dy * dy;
      if (!len2) continue;
      var t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / len2));
      var hit = {
        distance: Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy),
        along: route.along[i - 1] + t * Math.sqrt(len2),
        side: dx * (y - a[1]) - dy * (x - a[0]) >= 0 ? "左" : "右",
      };
      hits.push(hit);
      if (!best || hit.distance < best.distance) best = hit;
    }
    var ambiguous = hits.some(function (h) {
      return h.side !== best.side && h.distance - best.distance < 20 && Math.abs(h.along - best.along) > 500;
    });
    return { distance: best.distance, along: best.along, side: ambiguous ? "" : best.side };
  }

  function removeDuplicates(shops) {
    // 地図には同じ店が「点」と「建物」で 2 回載っていることがある
    var kept = [];
    shops.forEach(function (s) {
      var twin = kept.some(function (k) {
        return k.brand && k.brand === s.brand && Math.hypot(k.x - s.x, k.y - s.y) < 40;
      });
      if (!twin) kept.push(s);
    });
    return kept;
  }

  function thinOut(shops, everyKm) {
    if (!(everyKm > 0)) return shops;
    var bins = {};
    shops.forEach(function (s) {
      var key = Math.floor(s.along / (everyKm * 1000));
      if (!bins[key] || s.distance < bins[key].distance) bins[key] = s;
    });
    return Object.keys(bins).map(function (k) { return bins[k]; })
      .sort(function (a, b) { return a.along - b.along; });
  }

  // options: distance（ルートからの距離 m）, everyKm（0 なら間引かない）, majorOnly（大手だけ）
  function findShops(points, stores, options) {
    var route = buildRoute(points);
    var margin = options.distance + 50;
    var minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    route.xy.forEach(function (p) {
      minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]);
      minY = Math.min(minY, p[1]); maxY = Math.max(maxY, p[1]);
    });
    var shops = [];
    stores.forEach(function (s) {
      var p = route.project(s[0], s[1]);
      if (p[0] < minX - margin || p[0] > maxX + margin || p[1] < minY - margin || p[1] > maxY + margin) return;
      var brand = shortBrand(s[2]);
      if (options.majorOnly && !brand) return;
      var near = nearest(route, p[0], p[1], options.distance);
      if (!near) return;
      shops.push({
        lat: s[0], lon: s[1], x: p[0], y: p[1], brand: brand, fullName: [s[2] || "コンビニ", s[3]].filter(Boolean).join(" "),
        distance: near.distance, along: near.along, side: near.side,
      });
    });
    shops.sort(function (a, b) { return a.along - b.along; });
    shops = thinOut(removeDuplicates(shops), options.everyKm);
    shops.forEach(function (s) {
      // BiNavi は全角 10 文字ほどで切れるので「セブン左250m」の形に収める
      var base = s.brand || Array.from(s.fullName).slice(0, 5).join("");
      s.label = base + s.side + Math.max(10, Math.round(s.distance / 10) * 10) + "m";
    });
    return { shops: shops, lengthM: route.length };
  }

  // 店データの範囲から外れるルートは「店がない」と区別できないので、知らせるために調べる
  function outsideArea(points, area) {
    return points.some(function (p) {
      return p[0] < area[0] || p[1] < area[1] || p[0] > area[2] || p[1] > area[3];
    });
  }

  function escapeXml(s) {
    return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  // 元のファイルの文字は変えず、<wpt> だけを差し込む（GPX 1.1 では wpt は rte・trk より前）
  function insertWaypoints(gpx, shops) {
    var at = gpx.search(/[ \t]*<(rte|trk)[\s>]/);
    if (at < 0) throw new Error("GPX の中にルートが見つかりません。");
    var wpts = shops.map(function (s) {
      var name = escapeXml(s.label);
      return '  <wpt lat="' + s.lat + '" lon="' + s.lon + '">\n    <name>' + name + "</name>\n    <cmt>" + name +
        "</cmt>\n    <desc>" + escapeXml((s.along / 1000).toFixed(1) + "km " + s.fullName) +
        "</desc>\n    <sym>Convenience Store</sym>\n    <type>convenience</type>\n  </wpt>\n";
    }).join("");
    return gpx.slice(0, at) + wpts + gpx.slice(at);
  }

  return { parseTrack: parseTrack, findShops: findShops, insertWaypoints: insertWaypoints, outsideArea: outsideArea, shortBrand: shortBrand };
})();
