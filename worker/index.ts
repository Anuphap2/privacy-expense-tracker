import { Hono } from "hono";
import { transactionsRoute, type AppBindings } from "./transactions";

const app = new Hono<AppBindings>();

// Strict Privacy Guard: reject image or multipart payloads at the API boundary
app.use("/api/*", async (c, next) => {
  const contentType = (c.req.header("content-type") || "").toLowerCase();
  if (contentType.startsWith("image/") || contentType.includes("multipart/form-data")) {
    return c.json(
      {
        error: "เซิร์ฟเวอร์ไม่อนุญาตให้อัปโหลดรูปภาพ การอ่านสลิปต้องทำบนเครื่องผู้ใช้เท่านั้น",
        code: "PRIVACY_UPLOAD_BLOCKED",
      },
      415
    );
  }
  await next();
});

app.get("/api/health", (c) => {
  return c.json({ ok: true });
});

app.route("/api/transactions", transactionsRoute);

app.notFound((c) => {
  if (c.req.path.startsWith("/api/")) {
    return c.json({ error: "ไม่พบ API endpoint ที่ร้องขอ" }, 404);
  }
  return c.text("Not Found", 404);
});

app.onError((err, c) => {
  console.error(
    JSON.stringify({
      event: "unhandled_worker_error",
      path: c.req.path,
      error: err instanceof Error ? err.message : String(err),
    })
  );
  return c.json({ error: "เกิดข้อผิดพลาดภายในระบบ" }, 500);
});

export default app;
