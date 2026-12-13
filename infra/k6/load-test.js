import http from "k6/http";
import { check, sleep } from "k6";

export const options = {
  stages: [
    { duration: "15s", target: 25 },
    { duration: "30s", target: 100 },
    { duration: "15s", target: 0 },
  ],
  thresholds: {
    http_req_failed: ["rate<0.01"],
    http_req_duration: ["p(95)<500"],
  },
};

const BASE_URL = __ENV.API_URL || "http://localhost:4000";

export default function () {
  const healthRes = http.get(`${BASE_URL}/api/v1/health`);
  check(healthRes, {
    "health status 200": (r) => r.status === 200,
    "no-store header present": (r) =>
      (r.headers["Cache-Control"] || "").includes("no-store"),
  });
  sleep(0.5);
}
