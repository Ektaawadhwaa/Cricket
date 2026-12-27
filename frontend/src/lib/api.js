const API_URL = import.meta.env.VITE_API_URL || "http://localhost:5000";
export const AUTH_REQUIRED_EVENT = "krikbuzz:auth-required";

async function request(path, { method = "GET", body, token } = {}) {
  const response = await fetch(`${API_URL}${path}`, {
    method,
    headers: {
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {})
    },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401 && token && typeof window !== "undefined") {
      window.dispatchEvent(new Event(AUTH_REQUIRED_EVENT));
    }
    const error = new Error(data.message || `Request failed (${response.status})`);
    error.status = response.status;
    error.moderation = data.moderation;
    throw error;
  }
  return data;
}

export const api = {
  signup: (data) => request("/api/auth/signup", { method: "POST", body: data }),
  login: (data) => request("/api/auth/login", { method: "POST", body: data }),
  getMatches: (token) => request("/api/matches", { token }),
  getMatch: (id, token) => request(`/api/matches/${id}`, { token }),
  getScorecard: (id, token) => request(`/api/matches/${id}/scorecard`, { token }),
  getBalls: (id, since, token) => request(`/api/matches/${id}/balls?since=${encodeURIComponent(since)}`, { token }),
  predict: (id, data, token) => request(`/api/matches/${id}/predictions`, { method: "POST", body: data, token }),
  getLeaderboard: (id, token) => request(`/api/matches/${id}/leaderboard`, { token }),
  sendChat: (id, text, token) => request(`/api/matches/${id}/chat`, { method: "POST", body: { text }, token }),
  ask: (id, question, token) => request(`/api/matches/${id}/ask`, { method: "POST", body: { question }, token }),
  simulate: (id, token) => request(`/api/matches/${id}/simulate`, { method: "POST", token })
};