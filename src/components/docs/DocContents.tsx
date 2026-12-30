"use client";

import { useEffect, useState } from "react";
import { DocWord } from "./DocWord";
import s from "./docs.module.css";

/** The sections of this page. A square fills in once you reach its section. */
export default function DocContents({ items }: { items: { id: string; text: string }[] }) {
  const [reached, setReached] = useState(0);
  useEffect(() => {
    let frame = 0;
    const read = () => {
      frame = 0;
      const atEnd = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
      const passed = items.filter(({ id }) => (document.getElementById(id)?.getBoundingClientRect().top ?? Infinity) < 150).length;
      setReached(atEnd && passed ? items.length : passed);
    };
    const plan = () => { frame ||= requestAnimationFrame(read); };
    read();
    window.addEventListener("scroll", plan, { passive: true });
    window.addEventListener("resize", plan);
    return () => { cancelAnimationFrame(frame); window.removeEventListener("scroll", plan); window.removeEventListener("resize", plan); };
  }, [items]);
  return <nav className={s.contents} aria-labelledby="on-this-page">
    <h2 id="on-this-page"><DocWord text="On this page" /></h2>
    <ul>{items.map(({ id, text }, at) => <li key={id} data-reached={at < reached || undefined}>
      <a href={"#" + id} aria-current={at === reached - 1 ? "location" : undefined}>{text}</a>
    </li>)}</ul>
  </nav>;
}
