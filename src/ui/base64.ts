// Avoid a callback and an intermediate array of JS numbers per byte on older webviews.
export function decodeBase64(value: string): Uint8Array<ArrayBuffer> {
  const native = Uint8Array as typeof Uint8Array & { fromBase64?: (s: string) => Uint8Array<ArrayBuffer> }
  if (native.fromBase64) return native.fromBase64(value)
  const binary = atob(value)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < bytes.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}
