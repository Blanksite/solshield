import Link from "next/link";
import type { ReactNode } from "react";
import type { Block, Inline } from "@/lib/docs/markdown";
import { CopyCode } from "./CopyButtons";
import s from "./docs.module.css";

const CALLOUT_ICON = {
  tip: "M5 0h1v2h-1zM1 2h1v1h-1zM9 2h1v1h-1zM4 3h3v1h1v3h-1v1h-3v-1h-1v-3h1zM0 5h1v1h-1zM10 5h1v1h-1zM4 9h3v2h-3z",
  warning: "M5 0h1v2h1v2h1v2h1v2h1v2h1v1h-11v-1h1v-2h1v-2h1v-2h1v-2h1zM5 4v3h1v-3zM5 8v1h1v-1z",
  note: "M0 0h11v11h-11zM5 2v1h1v-1zM5 4v5h1v-5z",
};

function DocLink({ href, className, children }: { href: string; className?: string; children: ReactNode }) {
  const outside = href.startsWith("https://");
  if (outside) return <a className={className} href={href} target="_blank" rel="noreferrer">{children}</a>;
  // Pages made of plain HTML need a full visit.
  if (href.startsWith("/docs") || href.startsWith("#")) return <Link className={className} href={href}>{children}</Link>;
  return <a className={className} href={href}>{children}</a>;
}

function Text({ nodes }: { nodes: Inline[] }) {
  return <>{nodes.map((node, at) => typeof node === "string" ? node
    : node.type === "strong" ? <strong key={at}><Text nodes={node.children} /></strong>
    : node.type === "code" ? <code key={at}>{node.text}</code>
    : node.type === "swatch" ? <i key={at} className={s.swatch} data-color={node.color} aria-hidden="true" />
    : <DocLink key={at} href={node.href}><Text nodes={node.children} /></DocLink>)}</>;
}

export { Text as DocText };

export default function DocBlocks({ blocks }: { blocks: Block[] }) {
  return <>{blocks.map((block, at) => {
    if (block.type === "heading") {
      const Tag = block.level === 2 ? "h2" : "h3";
      return <Tag key={at} id={block.id}><a href={"#" + block.id}><Text nodes={block.children} /></a></Tag>;
    }
    if (block.type === "paragraph") return <p key={at}><Text nodes={block.children} /></p>;
    if (block.type === "button") return <p key={at} className={s.action}><DocLink href={block.href} className={s.button}><Text nodes={block.children} /></DocLink></p>;
    if (block.type === "list") {
      const Tag = block.ordered ? "ol" : "ul";
      return <Tag key={at}>{block.items.map((item, index) => <li key={index}><Text nodes={item} /></li>)}</Tag>;
    }
    if (block.type === "table") {
      const labelled = block.head.some(cell => cell.length);
      return <div key={at} className={s.table} data-columns={block.head.length}><table>
        {labelled ? <thead><tr>{block.head.map((cell, index) => <th key={index} scope="col"><Text nodes={cell} /></th>)}</tr></thead> : null}
        <tbody>{block.rows.map((row, index) => <tr key={index}>{row.map((cell, column) => column
          ? <td key={column}><Text nodes={cell} /></td> : <th key={column} scope="row"><Text nodes={cell} /></th>)}</tr>)}</tbody>
      </table></div>;
    }
    if (block.type === "code") return <div key={at} className={s.code}><pre tabIndex={0}><code>{block.text}</code></pre><CopyCode text={block.text} /></div>;
    if (block.type === "figure") return <figure key={at} className={s.figure} style={{ maxWidth: block.width }}>
      <img src={block.src} width={block.width} height={block.height} alt="" loading="lazy" decoding="async" /><figcaption>{block.alt}</figcaption>
    </figure>;
    return <aside key={at} className={s.callout} data-kind={block.kind}>
      <svg viewBox="0 0 11 11" width="22" height="22" shapeRendering="crispEdges" fillRule="evenodd" aria-hidden="true"><path d={CALLOUT_ICON[block.kind]} /></svg>
      <p><strong>{block.title}</strong><Text nodes={block.children} /></p>
    </aside>;
  })}</>;
}
