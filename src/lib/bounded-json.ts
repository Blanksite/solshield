export class JsonBodyTooLargeError extends Error {}

export async function readBoundedJsonObject(
  request: Request | Response,
  maxBytes: number
): Promise<Record<string, unknown>> {
  const declaredLength = request.headers.get("content-length");
  if (declaredLength && Number(declaredLength) > maxBytes) {
    void request.body?.cancel().catch(() => undefined);
    throw new JsonBodyTooLargeError();
  }

  const reader = request.body?.getReader();
  if (!reader) throw new Error("Missing JSON body.");

  const decoder = new TextDecoder("utf-8", { fatal: true });
  let totalBytes = 0;
  let text = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) throw new JsonBodyTooLargeError();
      text += decoder.decode(value, { stream: true });
    }
    const body: unknown = JSON.parse(text + decoder.decode());
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw new Error("Expected a JSON object.");
    }
    return body as Record<string, unknown>;
  } catch (error) {
    void reader.cancel().catch(() => undefined);
    throw error;
  } finally {
    reader.releaseLock();
  }
}
