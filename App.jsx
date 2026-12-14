import React, { useEffect, useMemo, useState } from "react";
import {
  MapContainer,
  TileLayer,
  Marker,
  Popup,
  useMap,
  useMapEvents
} from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import "./style.css";

// Стартовая точка — Москва. Карту можно перемещать по всей России.
const RUSSIA_CENTER = [55.751244, 37.618423];

const CATEGORY_INFO = {
  football: { label: "Футбол", icon: "⚽" },
  basketball: { label: "Баскетбол", icon: "🏀" },
  volleyball: { label: "Волейбол", icon: "🏐" },
  tennis: { label: "Теннис", icon: "🎾" },
  hockey: { label: "Хоккей и лёд", icon: "🏒" },
  athletics: { label: "Лёгкая атлетика", icon: "🏃" },
  workout: { label: "Воркаут и фитнес", icon: "💪" },
  swimming: { label: "Бассейны", icon: "🏊" },
  skate: { label: "Скейт-парки", icon: "🛹" },
  combat: { label: "Единоборства", icon: "🥋" },
  other: { label: "Другие виды спорта", icon: "🏟️" }
};

const ALL_CATEGORIES = [
  { value: "all", label: "Все виды спорта" },
  ...Object.entries(CATEGORY_INFO).map(([value, info]) => ({
    value,
    label: info.label
  }))
];

const userIcon = L.divIcon({
  className: "user-marker",
  html: '<div class="user-dot"></div>',
  iconSize: [20, 20],
  iconAnchor: [10, 10]
});

function makeSportIcon(category) {
  const emoji = CATEGORY_INFO[category]?.icon || "🏟️";
  return L.divIcon({
    className: "football-marker",
    html: `<div class="marker-inner">${emoji}</div>`,
    iconSize: [36, 36],
    iconAnchor: [18, 18]
  });
}

function getDistance(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;

  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) ** 2;

  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function classifySport(tags = {}) {
  const sport = String(tags.sport || "").toLowerCase();
  const leisure = String(tags.leisure || "").toLowerCase();
  const amenity = String(tags.amenity || "").toLowerCase();
  const building = String(tags.building || "").toLowerCase();
  const name = String(tags.name || "").toLowerCase();
  const text = `${sport} ${leisure} ${amenity} ${building} ${name}`;

  if (/soccer|football|мини-футбол|футбол/.test(text)) return "football";
  if (/basketball|баскетбол/.test(text)) return "basketball";
  if (/volleyball|beachvolleyball|волейбол/.test(text)) return "volleyball";
  if (/tennis|table_tennis|теннис/.test(text)) return "tennis";
  if (/hockey|ice_hockey|хоккей|ice_rink/.test(text)) return "hockey";
  if (/athletics|running|track|легкая атлетика|лёгкая атлетика/.test(text)) {
    return "athletics";
  }
  if (/fitness|workout|exercise|calisthenics|воркаут|тренажер|тренажёр/.test(text)) {
    return "workout";
  }
  if (/swimming| бассейн|pool|плавание/.test(` ${text}`)) return "swimming";
  if (/skateboard|skate|скейт/.test(text)) return "skate";
  if (/martial_arts|karate|judo|boxing|wrestling|единоборств|бокс|дзюдо|карате/.test(text)) {
    return "combat";
  }

  // Если объект отмечен как спортивный, но конкретный вид спорта неизвестен.
  return "other";
}

function getObjectType(tags = {}, category) {
  const leisure = String(tags.leisure || "").toLowerCase();
  const amenity = String(tags.amenity || "").toLowerCase();
  const building = String(tags.building || "").toLowerCase();

  if (leisure === "stadium") return "Стадион";
  if (leisure === "sports_centre" || building === "sports_hall") {
    return "Спортивный комплекс";
  }
  if (leisure === "pitch") return "Спортивная площадка";
  if (leisure === "track") return "Беговая дорожка";
  if (leisure === "fitness_station" || leisure === "fitness_centre") {
    return "Спортивная зона / фитнес";
  }
  if (leisure === "ice_rink") return "Ледовая площадка";
  if (leisure === "swimming_pool" || amenity === "swimming_pool") return "Бассейн";
  if (leisure === "skatepark") return "Скейт-парк";
  if (amenity === "gym") return "Спортивный зал";
  return CATEGORY_INFO[category]?.label || "Спортивный объект";
}

function MapController({ position, zoom }) {
  const map = useMap();

  useEffect(() => {
    map.flyTo(position, zoom, { duration: 1 });
  }, [position, zoom, map]);

  return null;
}

// Запоминаем центр карты после ручного перемещения,
// чтобы кнопка поиска искала именно в выбранной области.
function MapViewportTracker({ onChange }) {
  const map = useMapEvents({
    moveend: () => {
      const center = map.getCenter();
      onChange([center.lat, center.lng]);
    }
  });

  return null;
}

export default function App() {
  const [position, setPosition] = useState(RUSSIA_CENTER);
  const [mapPosition, setMapPosition] = useState(RUSSIA_CENTER);
  const [fields, setFields] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [radius, setRadius] = useState(5000);
  const [selectedField, setSelectedField] = useState(null);
  const [zoom, setZoom] = useState(5);
  const [categoryFilter, setCategoryFilter] = useState("all");

  async function loadFields(coords = position, searchRadius = radius) {
    setLoading(true);
    setError("");
    setFields([]);
    setSelectedField(null);

    const [lat, lon] = coords;

    // Ищем спортивные площадки разных типов, а также объекты,
    // у которых в OpenStreetMap указан тег sport.
    const query = `
      [out:json][timeout:40];
      (
        nwr(around:${searchRadius},${lat},${lon})["leisure"~"^(pitch|sports_centre|stadium|track|fitness_station|fitness_centre|ice_rink|swimming_pool|golf_course|water_park|horse_riding|skatepark)$"];
        nwr(around:${searchRadius},${lat},${lon})["sport"];
        nwr(around:${searchRadius},${lat},${lon})["amenity"~"^(gym|swimming_pool)$"];
        nwr(around:${searchRadius},${lat},${lon})["building"="sports_hall"];
      );
      out center tags;
    `;

    const servers = [
      "https://overpass-api.de/api/interpreter",
      "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
      "https://overpass.private.coffee/api/interpreter"
    ];

    try {
      let data = null;
      let lastError = null;

      for (const server of servers) {
        try {
          const response = await fetch(server, {
            method: "POST",
            body: new URLSearchParams({ data: query })
          });

          if (!response.ok) {
            lastError = new Error(`Сервер ответил: ${response.status}`);
            continue;
          }

          const result = await response.json();

          if (Array.isArray(result.elements)) {
            data = result;
            break;
          }

          lastError = new Error("Сервер вернул неполные данные");
        } catch (requestError) {
          lastError = requestError;
        }
      }

      if (!data) {
        throw lastError || new Error("Не удалось подключиться к серверам карты");
      }

      const uniqueObjects = new Map();

      data.elements.forEach((item) => {
        const objectLat = item.lat ?? item.center?.lat;
        const objectLon = item.lon ?? item.center?.lon;

        if (objectLat == null || objectLon == null) return;

        const tags = item.tags || {};
        const category = classifySport(tags);
        const id = `${item.type || "object"}-${item.id}`;

        if (uniqueObjects.has(id)) return;

        uniqueObjects.set(id, {
          id,
          name:
            tags.name ||
            tags["name:ru"] ||
            tags["name:en"] ||
            CATEGORY_INFO[category].label,
          lat: objectLat,
          lon: objectLon,
          category,
          categoryLabel: CATEGORY_INFO[category].label,
          objectType: getObjectType(tags, category),
          sport: tags.sport || "",
          address: [
            tags["addr:city"],
            tags["addr:street"],
            tags["addr:housenumber"]
          ].filter(Boolean).join(", "),
          distance: getDistance(lat, lon, objectLat, objectLon)
        });
      });

      const result = Array.from(uniqueObjects.values());
      result.sort((a, b) => a.distance - b.distance);
      setFields(result);

      if (result.length === 0) {
        setError("В этой области пока не найдено отмеченных спортивных объектов. Попробуй изменить радиус или переместить карту.");
      }
    } catch (requestError) {
      console.error(requestError);
      setError("Не удалось загрузить спортивные объекты. Попробуй ещё раз через несколько секунд.");
    } finally {
      setLoading(false);
    }
  }

  function locateUser() {
    if (!navigator.geolocation) {
      setError("Твой браузер не поддерживает геолокацию.");
      return;
    }

    setLoading(true);
    setError("");

    navigator.geolocation.getCurrentPosition(
      (result) => {
        const coords = [
          result.coords.latitude,
          result.coords.longitude
        ];

        setPosition(coords);
        setMapPosition(coords);
        setZoom(13);
        loadFields(coords, radius);
      },
      () => {
        setLoading(false);
        setError("Разреши доступ к местоположению в браузере или перемести карту вручную.");
      },
      {
        enableHighAccuracy: true,
        timeout: 15000
      }
    );
  }

  useEffect(() => {
    loadFields(RUSSIA_CENTER, radius);
    // Первоначальная загрузка объектов около стартовой точки.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filteredFields = useMemo(() => {
    const normalizedSearch = search.trim().toLowerCase();

    return fields.filter((field) => {
      const matchesSearch =
        field.name.toLowerCase().includes(normalizedSearch) ||
        field.objectType.toLowerCase().includes(normalizedSearch) ||
        field.categoryLabel.toLowerCase().includes(normalizedSearch) ||
        field.address.toLowerCase().includes(normalizedSearch);

      const matchesCategory =
        categoryFilter === "all" || field.category === categoryFilter;

      return matchesSearch && matchesCategory;
    });
  }, [fields, search, categoryFilter]);

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-icon">🏟️</div>
          <div>
            <h1>Sports Map</h1>
            <p>Найди спортивную площадку</p>
          </div>
        </div>

        <div className="search-box">
          <span>⌕</span>
          <input
            type="text"
            placeholder="Поиск площадки или адреса..."
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>

        <button className="location-button" onClick={locateUser}>
          ◎ Найти рядом со мной
        </button>

        <div className="radius-box">
          <div className="radius-header">
            <span>Радиус поиска</span>
            <strong>{radius / 1000} км</strong>
          </div>

          <input
            type="range"
            min="1000"
            max="15000"
            step="1000"
            value={radius}
            onChange={(event) => setRadius(Number(event.target.value))}
          />

          <div className="range-labels">
            <span>1 км</span>
            <span>15 км</span>
          </div>

          <button
            className="apply-button"
            onClick={() => loadFields(mapPosition, radius)}
          >
            Искать в этой области
          </button>
        </div>

        <div className="radius-box">
          <div className="radius-header">
            <span>Вид спорта</span>
          </div>
          <select
            value={categoryFilter}
            onChange={(event) => setCategoryFilter(event.target.value)}
            style={{
              width: "100%",
              padding: "11px",
              marginTop: "10px",
              border: "1px solid #e1e7e2",
              borderRadius: "10px",
              background: "#fff",
              color: "#26352b",
              fontSize: "14px"
            }}
          >
            {ALL_CATEGORIES.map((category) => (
              <option key={category.value} value={category.value}>
                {category.label}
              </option>
            ))}
          </select>
        </div>

        <div className="results-header">
          <h2>Спортивные объекты</h2>
          <span className="count">{filteredFields.length}</span>
        </div>

        <div className="field-list">
          {loading && (
            <div className="empty-state">
              <div className="loader" />
              <p>Ищем спортивные объекты...</p>
            </div>
          )}

          {!loading && error && (
            <div className="empty-state">
              <p>{error}</p>
              <button onClick={() => loadFields(mapPosition, radius)}>
                Повторить
              </button>
            </div>
          )}

          {!loading && !error && filteredFields.length === 0 && (
            <div className="empty-state">
              <p>Объекты не найдены</p>
              <span>Попробуй изменить фильтр или увеличить радиус поиска</span>
            </div>
          )}

          {!loading &&
            !error &&
            filteredFields.map((field) => (
              <button
                className={`field-card ${
                  selectedField?.id === field.id ? "selected" : ""
                }`}
                key={field.id}
                onClick={() => {
                  setSelectedField(field);
                  setMapPosition([field.lat, field.lon]);
                  setZoom(17);
                }}
              >
                <div className="field-card-top">
                  <div className="field-icon">
                    {CATEGORY_INFO[field.category]?.icon || "🏟️"}
                  </div>
                  <div className="field-distance">
                    {field.distance < 1
                      ? `${Math.round(field.distance * 1000)} м`
                      : `${field.distance.toFixed(1)} км`}
                  </div>
                </div>

                <h3>{field.name}</h3>

                <div className="field-meta">
                  {field.objectType} · {field.categoryLabel}
                </div>
                {field.address && (
                  <div className="field-meta">📍 {field.address}</div>
                )}
              </button>
            ))}
        </div>

        <div className="sidebar-footer">
          Данные © OpenStreetMap
        </div>
      </aside>

      <main className="map-container">
        <MapContainer
          center={mapPosition}
          zoom={zoom}
          zoomControl={true}
          className="map"
        >
          <MapController position={mapPosition} zoom={zoom} />
          <MapViewportTracker onChange={setMapPosition} />

          <TileLayer
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          />

          <Marker position={position} icon={userIcon}>
            <Popup>Стартовая точка / ваше местоположение</Popup>
          </Marker>

          {filteredFields.map((field) => (
            <Marker
              key={field.id}
              position={[field.lat, field.lon]}
              icon={makeSportIcon(field.category)}
              eventHandlers={{
                click: () => setSelectedField(field)
              }}
            >
              <Popup>
                <strong>{field.name}</strong>
                <br />
                {field.objectType}
                <br />
                {field.categoryLabel}
                <br />
                Расстояние: {field.distance.toFixed(2)} км
              </Popup>
            </Marker>
          ))}
        </MapContainer>

        <div className="map-top-card">
          <div className="map-status">
            <span className="status-dot" />
            {loading
              ? "Поиск спортивных объектов..."
              : `Найдено объектов: ${filteredFields.length}`}
          </div>
        </div>

        <button className="map-locate-button" onClick={locateUser}>
          ◎
        </button>

        {selectedField && (
          <div className="selected-field">
            <button
              className="close-selected"
              onClick={() => setSelectedField(null)}
            >
              ×
            </button>

            <span className="selected-label">Выбранный объект</span>

            <h3>{selectedField.name}</h3>

            <p>
              {CATEGORY_INFO[selectedField.category]?.icon}{" "}
              {selectedField.objectType}
            </p>
            <p>
              📍 {selectedField.distance.toFixed(2)} км от точки поиска
            </p>
            {selectedField.address && <p>Адрес: {selectedField.address}</p>}

            <a
              href={`https://www.google.com/maps/dir/?api=1&destination=${selectedField.lat},${selectedField.lon}`}
              target="_blank"
              rel="noreferrer"
            >
              Построить маршрут →
            </a>
          </div>
        )}
      </main>
    </div>
  );
}
