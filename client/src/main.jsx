import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { CloudSun, MapPin, Send, Thermometer, Umbrella } from "lucide-react";
import "./styles.css";

function App() {
  const [location, setLocation] = useState("Chennai");
  const [weather, setWeather] = useState(null);
  const [message, setMessage] = useState("");
  const [messages, setMessages] = useState([
    { role: "assistant", text: "Ask me about rain, temperature, clothes, or outdoor plans." }
  ]);
  const [loading, setLoading] = useState(false);
  const [suggestions, setSuggestions] = useState([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [activeSuggestion, setActiveSuggestion] = useState(-1);

  async function loadWeather(nextLocation = location) {
    setLoading(true);
    try {
      const response = await fetch(`/api/weather?location=${encodeURIComponent(nextLocation)}`);
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      setWeather(data);
    } catch (error) {
      setMessages((old) => [...old, { role: "assistant", text: error.message }]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { loadWeather("Chennai"); }, []);

  useEffect(() => {
    const query = location.trim();
    if (query.length < 2) {
      setSuggestions([]);
      return undefined;
    }
    const timeout = window.setTimeout(async () => {
      try {
        const response = await fetch(`/api/locations?name=${encodeURIComponent(query)}`);
        const data = await response.json();
        if (response.ok) setSuggestions(data);
      } catch {
        setSuggestions([]);
      }
    }, 300);
    return () => window.clearTimeout(timeout);
  }, [location]);

  function selectSuggestion(place) {
    setLocation(place.name);
    setSuggestions([]);
    setShowSuggestions(false);
    setActiveSuggestion(-1);
    loadWeather(place.name);
  }

  function handleLocationKeyDown(event) {
    if (!showSuggestions || suggestions.length === 0) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveSuggestion((index) => (index + 1) % suggestions.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveSuggestion((index) => (index - 1 + suggestions.length) % suggestions.length);
    } else if (event.key === "Enter" && activeSuggestion >= 0) {
      event.preventDefault();
      selectSuggestion(suggestions[activeSuggestion]);
    } else if (event.key === "Escape") {
      setShowSuggestions(false);
    }
  }

  async function sendMessage(event) {
    event.preventDefault();
    if (!message.trim() || loading) return;
    const question = message.trim();
    setMessages((old) => [...old, { role: "user", text: question }]);
    setMessage("");
    setLoading(true);
    try {
      const response = await fetch("/api/agent/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: question, location })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      setMessages((old) => [...old, { role: "assistant", text: data.answer }]);
      setWeather({ place: data.place, current: data.forecast.current, daily: data.forecast.daily });
    } catch (error) {
      setMessages((old) => [...old, { role: "assistant", text: error.message }]);
    } finally {
      setLoading(false);
    }
  }

  const dates = weather?.daily?.time || [];
  const formatDate = (date) =>
    new Date(`${date}T12:00:00`).toLocaleDateString(undefined, {
      day: "2-digit",
      month: "short"
    });
  const formatWeekday = (date) =>
    new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { weekday: "short" });

  return (
    <main>
      <header>
        <div className="brand"><CloudSun /> Weather Agent</div>
        <form className="location" onSubmit={(event) => { event.preventDefault(); setShowSuggestions(false); loadWeather(location); }}>
          <MapPin size={18} />
          <div className="location-input">
            <input
              value={location}
              onChange={(event) => { setLocation(event.target.value); setShowSuggestions(true); setActiveSuggestion(-1); }}
              onFocus={() => setShowSuggestions(true)}
              onKeyDown={handleLocationKeyDown}
              aria-label="Location"
              aria-autocomplete="list"
              aria-expanded={showSuggestions && suggestions.length > 0}
            />
            {showSuggestions && suggestions.length > 0 && (
              <div className="suggestions" role="listbox">
                {suggestions.map((place, index) => (
                  <button
                    type="button"
                    role="option"
                    aria-selected={activeSuggestion === index}
                    className={activeSuggestion === index ? "active" : ""}
                    key={`${place.latitude}-${place.longitude}`}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => selectSuggestion(place)}
                  >
                    <strong>{place.name}</strong>
                    <small>{[place.admin1, place.country].filter(Boolean).join(", ")}</small>
                  </button>
                ))}
              </div>
            )}
          </div>
          <button className="search-button" type="submit">Search</button>
        </form>
      </header>

      <section className="grid">
        <div className="forecast panel">
          {weather ? (
            <>
              <div className="current">
                <div>
                  <p className="eyebrow">Current · {weather.place.name}</p>
                  <h1>{Math.round(weather.current.temperature_2m)}°C</h1>
                  <p>Feels like {Math.round(weather.current.apparent_temperature)}°C</p>
                </div>
                <CloudSun size={72} strokeWidth={1.2} />
              </div>
              <div className="metrics">
                <span><Thermometer /> Humidity {weather.current.relative_humidity_2m}%</span>
                <span><Umbrella /> Wind {Math.round(weather.current.wind_speed_10m)} km/h</span>
              </div>
              <h2>7-day forecast</h2>
              <div className="days">
                {dates.map((date, index) => (
                  <div className="day" key={date}>
                    <b>{index === 0 ? "Today" : formatWeekday(date)}</b>
                    <small className="date">{formatDate(date)}</small>
                    <CloudSun />
                    <strong>{Math.round(weather.daily.temperature_2m_max[index])}°</strong>
                    <small>{Math.round(weather.daily.temperature_2m_min[index])}°</small>
                    <small>{weather.daily.precipitation_probability_max[index]}% rain</small>
                  </div>
                ))}
              </div>
            </>
          ) : <p>{loading ? "Loading forecast…" : "Search for a location."}</p>}
        </div>

        <aside className="chat panel">
          <h2>Ask the agent</h2>
          <div className="messages">
            {messages.map((item, index) => (
              <div className={`message ${item.role}`} key={index}>{item.text}</div>
            ))}
            {loading && <div className="message assistant">Thinking…</div>}
          </div>
          <form onSubmit={sendMessage} className="composer">
            <input value={message} onChange={(event) => setMessage(event.target.value)} placeholder="Will it rain tomorrow?" />
            <button aria-label="Send" disabled={loading}><Send size={18} /></button>
          </form>
        </aside>
      </section>
    </main>
  );
}

createRoot(document.getElementById("root")).render(<App />);
