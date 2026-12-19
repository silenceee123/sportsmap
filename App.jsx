import React, { useEffect, useMemo, useState } from "react";
import { MapContainer, TileLayer, Marker, Popup, Circle, useMap, useMapEvents } from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import "./style.css";

const RUSSIA_VIEW = [61.5, 96];
const START_POINT = [55.751244, 37.618423];
const RADIUS_OPTIONS = [1000, 3000, 5000, 10000, 15000];

const TYPES = {
  football: { title: "Футбол", emoji: "⚽", color: "#16834b" },
  basketball: { title: "Баскетбол", emoji: "🏀", color: "#e58a31" },
  general: { title: "Универсальная площадка", emoji: "🏟️", color: "#5476d8" }
};

const iconFor = (kind) => L.divIcon({
  className: "sport-marker-wrap",
  html: '<div class="sport-marker ' + (kind || "general") + '">' + (TYPES[kind]?.emoji || "🏟️") + "</div>",
  iconSize: [40, 40],
  iconAnchor: [20, 20]
});

const pointIcon = L.divIcon({
  className: "point-marker-wrap",
  html: '<div class="point-marker"><span></span></div>',
  iconSize: [28, 28],
  iconAnchor: [14, 14]
});

function distanceKm(a, b, c, d) {
  const rad = (v) => v * Math.PI / 180;
  const x = Math.sin(rad(c - a) / 2) ** 2 +
    Math.cos(rad(a)) * Math.cos(rad(c)) * Math.sin(rad(d - b) / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
}

function sportValues(tags = {}) {
  return String(tags.sport || tags["sport:primary"] || "")
    .toLowerCase().split(/[;,]/).map((v) => v.trim()).filter(Boolean);
}

function classify(tags = {}) {
  const values = sportValues(tags);
  const words = [tags.name, tags.description, tags.leisure, tags.amenity]
    .filter(Boolean).join(" ").toLowerCase();
  const football = values.some((v) => /soccer|football|futsal/.test(v)) || /футбол|soccer|football|futsal/.test(words);
  const basketball = values.some((v) => /basketball/.test(v)) || /баскетбол|basketball/.test(words);
  if (football && !basketball) return "football";
  if (basketball && !football) return "basketball";
  return "general";
}

function facilityType(tags = {}) {
  const leisure = String(tags.leisure || "");
  const amenity = String(tags.amenity || "");
  const building = String(tags.building || "");
  if (leisure === "stadium") return "Стадион";
  if (leisure === "sports_centre" || building === "sports_hall") return "Спортивный комплекс";
  if (leisure === "pitch") return "Спортивная площадка";
  if (leisure === "fitness_station" || leisure === "fitness_centre") return "Зона уличных тренировок";
  if (leisure === "track") return "Беговая дорожка";
  if (amenity === "gym") return "Спортивный зал";
  if (leisure === "ice_rink") return "Ледовая площадка";
  return "Спортивная зона";
}

function surfaceLabel(tags = {}) {
  const raw = tags.surface || tags["surface:material"];
  if (!raw) return "Нет данных в OpenStreetMap";
  const names = {
    asphalt: "Асфальт", concrete: "Бетон", grass: "Натуральная трава",
    "artificial_turf": "Искусственная трава", tartan: "Резиновое / тартановое покрытие",
    rubber: "Резиновое покрытие", sand: "Песок", dirt: "Грунт",
    wood: "Дерево", gravel: "Щебень / гравий", ground: "Грунт"
  };
  return String(raw).split(";").map((v) => names[v.trim()] || v.trim()).join(", ");
}

function indoorLabel(tags = {}) {
  if (tags.indoor === "yes" || tags.building === "sports_hall" || tags.sport === "fitness") return "Закрытая площадка / помещение";
  if (tags.indoor === "no" || tags.leisure === "pitch" || tags.leisure === "stadium" || tags.leisure === "fitness_station") return "Открытая площадка";
  return "Не указано в OpenStreetMap";
}

function accessLabel(tags = {}) {
  const access = String(tags.access || "").toLowerCase();
  if (["private", "no", "customers", "members", "permit"].includes(access)) return "Доступ ограничен: " + access;
  if (["yes", "permissive", "public"].includes(access)) return "Доступ открыт по данным карты";
  if (tags.barrier === "fence" || tags.fenced === "yes") return "Есть ограждение; режим доступа не указан";
  return "Режим доступа не указан";
}

function formatLabel(tags = {}, kind) {
  const capacity = tags.capacity;
  const name = String(tags.name || "").toLowerCase();
  if (kind === "football") {
    if (/мини-футбол|мини футбол|футзал/.test(name) || sportValues(tags).includes("futsal")) return "Мини-футбол / футзал";
    if (tags["sport:format"]) return tags["sport:format"];
    return "Формат (5×5, 7×7 или 11×11) не указан";
  }
  if (kind === "basketball") {
    if (tags["basketball:3x3"] === "yes" || tags["sport:format"] === "3x3") return "Баскетбол 3×3";
    return "Полная площадка или 3×3 — формат не указан";
  }
  if (tags.sport) return "Виды активности: " + String(tags.sport).replaceAll(";", ", ");
  if (capacity) return "Вместимость: " + capacity;
  return "Универсальное использование; точный формат не указан";
}

function hoursLabel(tags = {}) {
  const hours = tags.opening_hours || tags["opening_hours:covid19"];
  if (!hours) return "Расписание не опубликовано";
  if (hours === "24/7") return "Круглосуточно";
  return "График по карте: " + hours;
}

function addressLabel(tags = {}) {
  const street = [tags["addr:street"], tags["addr:housenumber"]].filter(Boolean).join(", ");
  return [tags["addr:city"] || tags["addr:place"], street].filter(Boolean).join(", ") || "Адрес не указан";
}

function normalize(element, origin) {
  const tags = element.tags || {};
  const lat = element.lat ?? element.center?.lat;
  const lon = element.lon ?? element.center?.lon;
  if (lat == null || lon == null) return null;
  const kind = classify(tags);
  return {
    id: element.type + "-" + element.id,
    name: tags.name || tags["name:ru"] || tags["name:en"] || TYPES[kind].title,
    kind, type: facilityType(tags), lat, lon, tags,
    surface: surfaceLabel(tags), indoor: indoorLabel(tags),
    access: accessLabel(tags), format: formatLabel(tags, kind),
    hours: hoursLabel(tags), address: addressLabel(tags),
    distance: distanceKm(origin[0], origin[1], lat, lon)
  };
}

function MapController({ focus, zoom }) {
  const map = useMap();
  useEffect(() => { if (focus) map.flyTo(focus, zoom, { duration: 0.8 }); }, [focus, zoom, map]);
  return null;
}

function MapPicker({ onPick, onPan }) {
  useMapEvents({
    click(e) { onPick([e.latlng.lat, e.latlng.lng]); },
    moveend(e) {
      const c = e.target.getCenter();
      onPan([c.lat, c.lng]);
    }
  });
  return null;
}

function InfoRow({ label, value }) {
  return <div className="info-row"><span>{label}</span><strong>{value}</strong></div>;
}

export default function App() {
  const [searchPoint, setSearchPoint] = useState(START_POINT);
  const [focus, setFocus] = useState(RUSSIA_VIEW);
  const [zoom, setZoom] = useState(3.4);
  const [radius, setRadius] = useState(5000);
  const [items, setItems] = useState([]);
  const [selected, setSelected] = useState(null);
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("Нажми на карту, чтобы выбрать точку поиска, или найди площадки рядом с собой.");
  const [searched, setSearched] = useState(false);

  async function searchArea(point = searchPoint, distance = radius) {
    setLoading(true);
    setMessage("Ищем спортивные объекты в выбранной области…");
    setSelected(null);
    const [lat, lon] = point;
    const q = '[out:json][timeout:35];(' +
      'nwr(around:' + distance + ',' + lat + ',' + lon + ')["sport"];' +
      'nwr(around:' + distance + ',' + lat + ',' + lon + ')["leisure"~"^(pitch|sports_centre|stadium|fitness_station|fitness_centre|track|ice_rink)$"];' +
      'nwr(around:' + distance + ',' + lat + ',' + lon + ')["amenity"~"^(gym|sports_centre)$"];' +
      'nwr(around:' + distance + ',' + lat + ',' + lon + ')["building"="sports_hall"];' +
      ');out center tags;';
    const servers = [
      "https://overpass-api.de/api/interpreter",
      "https://overpass.private.coffee/api/interpreter",
      "https://maps.mail.ru/osm/tools/overpass/api/interpreter"
    ];
    try {
      let payload = null;
      let lastError = null;
      for (const server of servers) {
        try {
          const response = await fetch(server, {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
            body: new URLSearchParams({ data: q })
          });
          if (!response.ok) throw new Error("Сервер карты ответил " + response.status);
          const data = await response.json();
          if (!Array.isArray(data.elements)) throw new Error("Некорректный ответ карты");
          payload = data;
          break;
        } catch (e) { lastError = e; }
      }
      if (!payload) throw lastError || new Error("Сервисы карты временно недоступны");
      const unique = new Map();
      payload.elements.forEach((el) => {
        const item = normalize(el, point);
        if (item) unique.set(item.id, item);
      });
      const found = Array.from(unique.values()).sort((a, b) => a.distance - b.distance);
      setItems(found);
      setSearched(true);
      setMessage(found.length
        ? "Найдено объектов: " + found.length + ". Данные зависят от заполненности OpenStreetMap."
        : "В этой области объектов не найдено. Попробуй увеличить радиус или выбрать другую точку.");
    } catch (e) {
      console.error(e);
      setMessage("Не удалось загрузить данные. Попробуй ещё раз немного позже.");
    } finally { setLoading(false); }
  }

  function locateMe() {
    if (!navigator.geolocation) {
      setMessage("Геолокация не поддерживается браузером.");
      return;
    }
    setLoading(true);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        const p = [coords.latitude, coords.longitude];
        setSearchPoint(p);
        setFocus(p);
        setZoom(13);
        searchArea(p, radius);
      },
      () => {
        setLoading(false);
        setMessage("Не удалось определить местоположение. Можно выбрать точку нажатием на карту.");
      },
      { enableHighAccuracy: true, timeout: 15000 }
    );
  }

  const filtered = useMemo(() => {
    const s = query.trim().toLowerCase();
    return items.filter((item) => {
      const matchesKind = filter === "all" || item.kind === filter || (filter === "general" && item.kind === "general");
      const matchesText = !s || [item.name, item.type, item.address, item.format].join(" ").toLowerCase().includes(s);
      return matchesKind && matchesText;
    });
  }, [items, filter, query]);

  return (
    <div className="app-shell">
      <aside className="side-panel">
        <header className="brand-row">
          <div className="brand-mark">S<span>+</span></div>
          <div><div className="brand-name">SPORTSMAP</div><div className="brand-sub">RUSSIA · ACTIVE CITY</div></div>
          <div className="live-chip"><i /> LIVE MAP</div>
        </header>

        <section className="intro">
          <div className="eyebrow">ЕДИНАЯ КАРТА СПОРТА</div>
          <h1>Найди место<br /><em>для движения.</em></h1>
          <p>Спортивные площадки, корты и зоны тренировок рядом с тобой или в любой точке России.</p>
        </section>

        <div className="search-field"><span>⌕</span><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Название, адрес или объект" /></div>

        <button className="geo-button" onClick={locateMe}><span>◎</span> Найти рядом со мной <b>↗</b></button>

        <section className="control-card">
          <div className="section-head"><span>ТОЧКА ПОИСКА</span><span className="muted">НАЖМИ НА КАРТУ</span></div>
          <div className="point-coords">{searchPoint[0].toFixed(4)}° N <span>/</span> {searchPoint[1].toFixed(4)}° E</div>
          <div className="radius-head"><span>Радиус поиска</span><strong>{radius / 1000} км</strong></div>
          <input className="radius-slider" type="range" min="1000" max="15000" step="1000" value={radius} onChange={(e) => setRadius(Number(e.target.value))} />
          <div className="range-ends"><span>1 км</span><span>15 км</span></div>
          <button className="search-area-button" onClick={() => searchArea() } disabled={loading}>{loading ? "Идёт поиск…" : "Искать в этой области"} <span>→</span></button>
        </section>

        <section className="filter-section">
          <div className="section-head"><span>КАТЕГОРИИ</span><span className="muted">ФИЛЬТР</span></div>
          <div className="filter-grid">
            <button className={filter === "all" ? "filter active" : "filter"} onClick={() => setFilter("all")}><span>✳</span>Все</button>
            <button className={filter === "football" ? "filter active" : "filter"} onClick={() => setFilter("football")}><span>⚽</span>Футбол</button>
            <button className={filter === "basketball" ? "filter active" : "filter"} onClick={() => setFilter("basketball")}><span>🏀</span>Баскетбол</button>
            <button className={filter === "general" ? "filter active" : "filter"} onClick={() => setFilter("general")}><span>🏟</span>Другие</button>
          </div>
        </section>

        <section className="results-section">
          <div className="results-title"><div><div className="section-head">ОБЪЕКТЫ ВЫБРАННОЙ ОБЛАСТИ</div><h2>Спортивные места</h2></div><div className="result-count">{filtered.length}</div></div>
          <div className="results-list">
            {loading && <div className="empty-results"><div className="spinner" /><p>Загружаем карту объектов…</p></div>}
            {!loading && filtered.map((item) => (
              <button key={item.id} className={"facility-card " + (selected?.id === item.id ? "chosen" : "")} onClick={() => { setSelected(item); setFocus([item.lat, item.lon]); setZoom(16); }}>
                <div className={"facility-icon " + item.kind}>{TYPES[item.kind].emoji}</div>
                <div className="facility-main"><strong>{item.name}</strong><span>{item.type} · {TYPES[item.kind].title}</span><small>{item.distance < 1 ? Math.round(item.distance * 1000) + " м" : item.distance.toFixed(1) + " км"} от точки поиска</small></div>
                <b className="card-arrow">↗</b>
              </button>
            ))}
            {!loading && searched && filtered.length === 0 && <div className="empty-results"><p>Ничего не найдено</p><small>Измени категорию, запрос или радиус поиска.</small></div>}
            {!loading && !searched && <div className="empty-results"><p>Карта готова к поиску</p><small>Выбери точку на карте и нажми «Искать в этой области».</small></div>}
          </div>
        </section>

        <footer className="side-footer"><span>© SPORTSMAP RUSSIA</span><span>DATA: OPENSTREETMAP</span></footer>
      </aside>

      <main className="map-stage">
        <MapContainer center={RUSSIA_VIEW} zoom={3.4} minZoom={2} maxZoom={19} zoomControl={false} className="leaflet-map">
          <MapController focus={focus} zoom={zoom} />
          <MapPicker onPick={(p) => { setSearchPoint(p); setSelected(null); }} onPan={setSearchPoint} />
          <TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
          <Marker position={searchPoint} icon={pointIcon}><Popup>Точка поиска. Нажми «Искать в этой области».</Popup></Marker>
          <Circle center={searchPoint} radius={radius} pathOptions={{ color: "#16834b", weight: 1, fillColor: "#16834b", fillOpacity: 0.055, dashArray: "5 7" }} />
          {filtered.map((item) => <Marker key={item.id} position={[item.lat, item.lon]} icon={iconFor(item.kind)} eventHandlers={{ click: () => setSelected(item) }}><Popup><strong>{item.name}</strong><br />{item.type}<br />{TYPES[item.kind].title}</Popup></Marker>)}
        </MapContainer>

        <div className="map-topbar">
          <div className="map-location"><span className="location-pulse" /><div><strong>РОССИЯ</strong><small>ИНТЕРАКТИВНАЯ КАРТА</small></div></div>
          <div className="map-top-actions"><span className="map-source">● ДАННЫЕ OPENSTREETMAP</span><button onClick={locateMe}>◎ Моя геопозиция</button></div>
        </div>

        <div className="map-hint"><span>⌖</span><div><strong>Выбери точку на карте</strong><small>Нажми в любом месте, чтобы искать рядом</small></div></div>

        <div className="map-zoom-controls"><button onClick={() => setZoom((z) => Math.min(19, z + 1))}>＋</button><button onClick={() => setZoom((z) => Math.max(2, z - 1))}>−</button></div>

        <div className="map-legend"><span><i className="legend-dot football" />Футбол</span><span><i className="legend-dot basketball" />Баскетбол</span><span><i className="legend-dot general" />Другие</span></div>

        {message && <div className={"toast " + (message.startsWith("Не удалось") ? "warning" : "")}>{loading ? <span className="toast-spinner" /> : <span>✦</span>}{message}</div>}

        {selected && <section className="detail-panel">
          <button className="detail-close" onClick={() => setSelected(null)}>×</button>
          <div className="detail-kicker">КАРТОЧКА ОБЪЕКТА <span>#{selected.id.split("-").pop()}</span></div>
          <div className="detail-title-row"><div className={"detail-icon " + selected.kind}>{TYPES[selected.kind].emoji}</div><div><h2>{selected.name}</h2><p>{selected.type}</p></div></div>
          <div className="detail-tags"><span>{TYPES[selected.kind].title}</span><span>{selected.indoor.includes("Закрытая") ? "В помещении" : selected.indoor.includes("Открытая") ? "На открытом воздухе" : "Тип не указан"}</span></div>
          <div className="detail-grid">
            <InfoRow label="Вид спорта" value={selected.tags.sport ? String(selected.tags.sport).replaceAll(";", ", ") : TYPES[selected.kind].title} />
            <InfoRow label="Формат игры" value={selected.format} />
            <InfoRow label="Покрытие" value={selected.surface} />
            <InfoRow label="Тип площадки" value={selected.indoor} />
            <InfoRow label="Режим доступа" value={selected.access} />
            <InfoRow label="Часы работы" value={selected.hours} />
            <InfoRow label="Адрес" value={selected.address} />
            <InfoRow label="Координаты" value={selected.lat.toFixed(5) + ", " + selected.lon.toFixed(5)} />
          </div>
          <div className="detail-note">Сведения показаны по тегам OpenStreetMap. Если поле не заполнено, это не означает, что объект закрыт или недоступен.</div>
          <a className="route-link" href={"https://www.openstreetmap.org/?mlat=" + selected.lat + "&mlon=" + selected.lon + "#map=18/" + selected.lat + "/" + selected.lon} target="_blank" rel="noreferrer">Открыть объект на карте ↗</a>
        </section>}
      </main>
    </div>
  );
}
