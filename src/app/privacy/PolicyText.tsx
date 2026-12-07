"use client";

import { useSiteLanguage } from "@/components/SiteLanguage";
import { policyCopy, type PolicyLine } from "./policy-copy";

const contactLinks: Record<string, string> = {
  "GitHub Issues": "https://github.com/Blanksite/solshield/issues",
  "@usesolshield": "https://x.com/usesolshield",
};

export default function PolicyText({ line }: { line: PolicyLine }) {
  const { lang } = useSiteLanguage();
  const text = policyCopy[lang][line];
  // The catalogue supplies wording. Only these fixed destinations become links.
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`|\[\[[^\]]+\]\])/g).map((part, index) => {
    if (part.startsWith("**")) return <strong key={index}>{part.slice(2, -2)}</strong>;
    if (part.startsWith("`")) return <code key={index} className="font-mono text-[#93C5FD]">{part.slice(1, -1)}</code>;
    if (part.startsWith("[[")) {
      const label = part.slice(2, -2);
      const href = line === "limited1" ? "https://developer.chrome.com/docs/webstore/program-policies/limited-use" : contactLinks[label];
      return <a key={index} href={href} className="text-[#93C5FD] underline" target={line === "contact1" ? "_blank" : undefined} rel={line === "contact1" ? "noreferrer" : undefined}>{label}</a>;
    }
    return part;
  });
}

