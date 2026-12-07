import Link from "next/link";
import { LanguageSelect, Translated } from "@/components/SiteLanguage";

export default function NotFound() {
  return <main className="mx-auto max-w-4xl px-5">
    <header className="flex h-16 items-center justify-between">
      <Link href="/" className="inline-flex items-center gap-2 font-semibold"><img src="/logo.png" width="30" height="30" alt="" />SolShield</Link>
      <LanguageSelect />
    </header>
    <section className="py-20">
      <p className="font-mono text-sm">404</p>
      <h1 className="my-4 text-3xl font-semibold"><Translated en="Page not found" id="Halaman tidak ditemukan" nl="Pagina niet gevonden" fr="Page introuvable" /></h1>
      <Link href="/" className="underline"><Translated en="Back to home" id="Kembali ke beranda" nl="Terug naar de startpagina" fr="Revenir à l’accueil" /></Link>
    </section>
  </main>;
}
