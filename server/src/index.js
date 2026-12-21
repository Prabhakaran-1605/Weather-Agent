import "dotenv/config";
import cors from "cors";
import express from "express";
import mongoose from "mongoose";

const app = express();
app.use(cors());
app.use(express.json());

const PORT = process.env.PORT || 5001;
const WEATHER_URL = "https://api.open-meteo.com/v1/forecast";
const GEOCODE_URL = "https://geocoding-api.open-meteo.com/v1/search";

let mongoReady = false;
let Chat;

async function connectMongo() {
  if (!process.env.MONGODB_URI) return;
  try {
    await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 3000 });
    mongoReady = true;
    const chatSchema = new mongoose.Schema({
      location: String,
      message: String,
      answer: String,
      createdAt: { type: Date, default: Date.now }
    });
    Chat = mongoose.models.Chat || mongoose.model("Chat", chatSchema);
  } catch (error) {
    console.warn("MongoDB unavailable; continuing without history.", error.message);
  }
}

async function geocode(location) {
  const url = new URL(GEOCODE_URL);
  url.searchParams.set("name", location);
  url.searchParams.set("count", "1");
  url.searchParams.set("language", "en");
  url.searchParams.set("format", "json");
  const response = await fetch(url);
  if (!response.ok) throw new Error("Location search failed");
  const data = await response.json();
  if (!data.results?.length) throw new Error(`I couldn't find "${location}".`);
  const place = data.results[0];
  return {
    name: place.name,
    country: place.country,
    latitude: place.latitude,
    longitude: place.longitude,
    timezone: place.timezone
  };
}

async function forecast(place, days = 7) {
  const url = new URL(WEATHER_URL);
  url.searchParams.set("latitude", place.latitude);
  url.searchParams.set("longitude", place.longitude);
  url.searchParams.set("timezone", "auto");
  url.searchParams.set("forecast_days", String(days));
  url.searchParams.set("current", "temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m");
  url.searchParams.set("daily", "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum");
  const response = await fetch(url);
  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`Forecast request failed (${response.status}): ${detail || "unknown provider error"}`);
  }
  return response.json();
}

function weatherLabel(code) {
  if (code === 0) return "clear";
  if (code <= 3) return "partly cloudy";
  if (code <= 48) return "foggy";
  if (code <= 67) return "rainy";
  if (code <= 77) return "snowy";
  if (code <= 82) return "rainy";
  if (code <= 99) return "stormy";
  return "variable";
}

function dayIndex(message, dates) {
  const lower = message.toLowerCase();
  if (lower.includes("tomorrow")) return 1;
  if (lower.includes("today") || lower.includes("now")) return 0;

  const weekdays = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
  const requestedDay = weekdays.find((day) => lower.includes(day));
  if (requestedDay) {
    const requestedNumber = weekdays.indexOf(requestedDay);
    const matches = dates
      .map((date, index) => ({ index, day: new Date(`${date}T12:00:00`).getDay() }))
      .filter((item) => item.day === requestedNumber);
    if (matches.length) return matches[0].index;
  }

  const inMatch = lower.match(/in\s+(\d+)\s+days?/);
  if (inMatch) return Math.min(Number(inMatch[1]), dates.length - 1);
  return 0;
}

function formatRequestedDay(index, dates) {
  const date = new Date(`${dates[index]}T12:00:00`);
  return date.toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" });
}

function buildAnswer(message, place, data) {
  const lower = message.toLowerCase();
  const daily = data.daily;
  const index = dayIndex(message, daily.time);
  const current = data.current;
  const max = daily.temperature_2m_max[index];
  const min = daily.temperature_2m_min[index];
  const rain = daily.precipitation_probability_max[index];
  const conditions = weatherLabel(daily.weather_code[index]);
  const dayName = formatRequestedDay(index, daily.time);

  if (lower.includes("breakdown") || lower.includes("detail")) {
    return `${dayName} in ${place.name}: ${conditions}. Temperature range: ${min}°C to ${max}°C. Maximum precipitation chance: ${rain}%. Precipitation expected: ${daily.precipitation_sum[index]} mm. Current temperature is ${current.temperature_2m}°C.`;
  }

  if (lower.includes("rain") || lower.includes("umbrella")) {
    return `${dayName} in ${place.name} has a ${rain}% maximum chance of precipitation (${daily.precipitation_sum[index]} mm expected). ${rain >= 50 ? "Take an umbrella." : "Rain is unlikely, but a light layer may still be useful."}`;
  }
  if (lower.includes("temperature") || lower.includes("hot") || lower.includes("cold")) {
    return `${dayName} in ${place.name}, expect ${min}°C to ${max}°C. It will feel ${max >= 30 ? "hot" : max <= 12 ? "cold" : "moderate"}.`;
  }
  if (lower.includes("outdoor") || lower.includes("outside") || lower.includes("walk")) {
    const suitable = rain < 50 && max < 35;
    return `${suitable ? "It should be suitable" : "Conditions may be unfavorable"} for outdoor plans in ${place.name} ${dayName.toLowerCase()}: ${conditions}, ${min}–${max}°C, and ${rain}% rain chance.`;
  }
  if (lower.includes("what to wear") || lower.includes("wear") || lower.includes("clothes")) {
    const clothing = max >= 28 ? "light breathable clothing" : max <= 12 ? "warm layers and a coat" : "a light jacket or layers";
    return `For ${place.name} ${dayName.toLowerCase()}, ${clothing}; temperatures are ${min}–${max}°C${rain >= 50 ? " and rain is possible, so bring a waterproof layer" : ""}.`;
  }
  return `${dayName} in ${place.name}: ${conditions}, ${min}–${max}°C, and a ${rain}% maximum chance of rain. Current temperature is ${current.temperature_2m}°C.`;
}

app.get("/api/health", (_req, res) => res.json({ ok: true }));

app.get("/api/locations", async (req, res) => {
  try {
    const name = String(req.query.name || "").trim();
    if (name.length < 2) return res.json([]);
    const url = new URL(GEOCODE_URL);
    url.searchParams.set("name", name);
    url.searchParams.set("count", "8");
    url.searchParams.set("language", "en");
    url.searchParams.set("format", "json");
    const response = await fetch(url);
    if (!response.ok) throw new Error("Location search failed");
    const data = await response.json();
    res.json((data.results || []).map((place) => ({
      name: place.name,
      country: place.country,
      admin1: place.admin1,
      latitude: place.latitude,
      longitude: place.longitude
    })));
  } catch (error) {
    res.status(502).json({ error: error.message });
  }
});

app.get("/api/weather", async (req, res) => {
  try {
    const location = String(req.query.location || "Chennai");
    const place = await geocode(location);
    const data = await forecast(place);
    res.json({ place, current: data.current, daily: data.daily });
  } catch (error) {
    res.status(404).json({ error: error.message });
  }
});

app.post("/api/agent/chat", async (req, res) => {
  try {
    const message = String(req.body.message || "").trim();
    const location = String(req.body.location || "Chennai").trim();
    if (!message) return res.status(400).json({ error: "Please enter a question." });
    const place = await geocode(location);
    const data = await forecast(place);
    const answer = buildAnswer(message, place, data);
    if (mongoReady && Chat) await Chat.create({ location: place.name, message, answer });
    res.json({ answer, place, forecast: { current: data.current, daily: data.daily } });
  } catch (error) {
    res.status(404).json({ error: error.message });
  }
});

await connectMongo();
app.listen(PORT, () => console.log(`Weather agent server running at http://localhost:${PORT}`));
