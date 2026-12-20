// Pure weather decisions for Momo (no network, no Electron), so they are easy
// to test. Codes are WMO weather codes as used by Open-Meteo.

const RAIN = new Set([51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82]);
const SNOW = new Set([71, 73, 75, 77, 85, 86]);
const THUNDER = new Set([95, 96, 99]);

const MIN = 60 * 1000;
const COOLDOWN = {
  "thunder-now": 90 * MIN,
  "thunder-soon": 120 * MIN,
  "rain-now": 90 * MIN,
  "rain-soon": 180 * MIN,
  "snow-now": 120 * MIN,
  "snow-soon": 180 * MIN,
  heat: 360 * MIN,
  cold: 360 * MIN,
};

function kindOf(code) {
  if (THUNDER.has(code)) return "thunder";
  if (RAIN.has(code)) return "rain";
  if (SNOW.has(code)) return "snow";
  return null;
}

function describe(code) {
  if (code === 0) return "clear sky ☀️";
  if (code === 1 || code === 2) return "partly cloudy ⛅";
  if (code === 3) return "cloudy ☁️";
  if (code === 45 || code === 48) return "foggy 🌫️";
  if (code >= 51 && code <= 57) return "drizzle 🌦️";
  if (code >= 61 && code <= 67) return "rainy 🌧️";
  if (code >= 71 && code <= 77) return "snowy ❄️";
  if (code >= 80 && code <= 82) return "rain showers 🌦️";
  if (code === 85 || code === 86) return "snow showers ❄️";
  if (THUNDER.has(code)) return "thunderstorm ⛈️";
  return "mixed weather";
}

function inHours(n) {
  return n <= 1 ? "an hour" : n + " hours";
}

// Index 0 of the hourly arrays is the current hour.
function analyze(data) {
  const cur = (data && data.current) || {};
  const hourly = (data && data.hourly) || {};
  const codes = hourly.weather_code || [];
  const prob = hourly.precipitation_probability || [];
  const temp = cur.temperature_2m;
  const nowKind = kindOf(cur.weather_code);
  const alerts = [];

  // Thunder (most important)
  if (nowKind === "thunder") {
    alerts.push({
      key: "thunder-now",
      text: "⚡ Thunderstorm! Save your work",
    });
  } else {
    for (let i = 1; i <= 4 && i < codes.length; i++) {
      if (kindOf(codes[i]) === "thunder") {
        alerts.push({
          key: "thunder-soon",
          text: "⚡ Thunder in " + inHours(i) + "! Save your work",
        });
        break;
      }
    }
  }

  // Rain
  if (nowKind === "rain") {
    alerts.push({
      key: "rain-now",
      text: "☔ It's raining! Take an umbrella",
    });
  } else if (nowKind !== "thunder" && !alerts.length) {
    // Rain chance counts too, but not when it is cold enough to be snow.
    const cold = nowKind === "snow" || (typeof temp === "number" && temp <= 1);
    for (let i = 1; i <= 3 && i < codes.length; i++) {
      if (kindOf(codes[i]) === "rain" || (!cold && (prob[i] || 0) >= 60)) {
        alerts.push({
          key: "rain-soon",
          text: "☔ Rain in " + inHours(i) + "! Take an umbrella",
        });
        break;
      }
    }
  }

  // Snow
  if (nowKind === "snow") {
    alerts.push({
      key: "snow-now",
      text: "❄️ It's snowing! Wrap up warm",
    });
  } else {
    for (let i = 1; i <= 3 && i < codes.length; i++) {
      if (kindOf(codes[i]) === "snow") {
        alerts.push({
          key: "snow-soon",
          text: "❄️ Snow in " + inHours(i) + "! Dress warm",
        });
        break;
      }
    }
  }

  // Temperature
  if (typeof temp === "number") {
    if (temp >= 38) {
      alerts.push({
        key: "heat",
        text: "🥵 " + Math.round(temp) + "°C! Stay cool, drink water 💧",
      });
    } else if (temp <= 8) {
      alerts.push({
        key: "cold",
        text: "🥶 Only " + Math.round(temp) + "°C! Dress warm",
      });
    }
  }

  return alerts;
}

// First alert that is not still "cooling down". Marks it as seen.
function pickAlert(alerts, seen, now) {
  for (const a of alerts) {
    const last = seen[a.key] || 0;
    if (now - last >= (COOLDOWN[a.key] || 180 * MIN)) {
      seen[a.key] = now;
      return a;
    }
  }
  return null;
}

function summary(data, place) {
  const cur = (data && data.current) || {};
  const prob = (
    (data && data.hourly && data.hourly.precipitation_probability) ||
    []
  ).slice(0, 4);
  const maxProb = prob.length ? Math.max(...prob) : null;

  let text = "";
  if (place) text += place + ": ";
  if (typeof cur.temperature_2m === "number") {
    text += Math.round(cur.temperature_2m) + "°C, ";
  }
  text += describe(cur.weather_code);
  if (maxProb !== null && maxProb >= 20)
    text += ". Rain chance " + maxProb + "%";
  return text;
}

module.exports = { analyze, pickAlert, summary, describe, kindOf };
