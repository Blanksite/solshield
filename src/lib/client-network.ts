import { isIP } from "node:net";

// The caller supplies the address validated by the trusted ingress adapter.
export function clientNetworkPrefix(ip: string): string {
  const bare = ip.split("%")[0];
  if (isIP(bare) === 4) return bare;
  if (isIP(bare) !== 6) return "unknown";
  const canonical = new URL(`http://[${bare}]`).hostname.slice(1, -1);
  const [prefix, suffix] = canonical.split("::");
  const left = prefix ? prefix.split(":") : [];
  const right = suffix ? suffix.split(":") : [];
  const missing = 8 - left.length - right.length;
  const words = [...left, ...Array<string>(missing).fill("0"), ...right].map(word => parseInt(word, 16));
  if (words.slice(0, 5).every(word => word === 0) && words[5] === 0xffff) {
    return [words[6] >> 8, words[6] & 255, words[7] >> 8, words[7] & 255].join(".");
  }
  return words.slice(0, 4).map(word => word.toString(16)).join(":") + "::/64";
}
