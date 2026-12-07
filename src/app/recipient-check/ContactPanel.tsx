"use client";

import { useToolText } from "@/components/ToolText";

import { useEffect, useState, type FormEvent } from "react";
import { BookOpen, Plus, Trash2 } from "lucide-react";
import { validateRecipientAddress, type RecipientNetwork } from "@/lib/recipient-check";
import { contactKey, contactLimit, persistContacts, readContacts, validContactName, type Contact, type ContactBook } from "./contacts";
import s from "./recipient-check.module.css";

type Notice = [string, ...string[]];

type Props = { network: RecipientNetwork; reference: string; onUse: (contact: Contact) => void };

export default function ContactPanel({ network, reference, onUse }: Props) {
  const t = useToolText();
  const [book, setBook] = useState<ContactBook | null>(null);
  const [name, setName] = useState("");
  const [notice, setNotice] = useState<Notice | null>(null);
  const [pendingRemoval, setPendingRemoval] = useState<string | null>(null);
  const label = network === "solana" ? "Solana" : "EVM";
  const parsed = validateRecipientAddress(network, reference);

  useEffect(() => {
    const refresh = () => setBook(readContacts(network));
    const onStorage = (event: StorageEvent) => {
      if (event.key === contactKey(network) || event.key === null) {
        refresh();
        setPendingRemoval(null);
        setNotice(null);
      }
    };
    refresh();
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [network]);

  function saveBook(contacts: Contact[], success: Notice) {
    if (persistContacts(network, contacts)) {
      setBook({ status: "available", contacts });
      setNotice(success);
      setPendingRemoval(null);
      return true;
    }
    setBook(readContacts(network));
    setNotice(["Your browser could not save this change. You can still compare addresses."]);
    return false;
  }

  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleanName = name.trim();
    const latest = readContacts(network);
    setBook(latest);
    if (latest.status !== "available" || !parsed.ok) return;
    if (!validContactName(cleanName)) {
      setNotice(["Enter a contact name using 1–60 visible characters."]);
      return;
    }
    const existing = latest.contacts.find(contact => contact.address === parsed.address);
    if (existing) {
      setNotice(["This reference is already saved as {0}.", existing.name]);
      return;
    }
    if (latest.contacts.length >= contactLimit) {
      setNotice(["Your {0} address book is full. Remove a contact to save another.", label]);
      return;
    }
    const next = [...latest.contacts, { name: cleanName, address: parsed.address }];
    if (saveBook(next, ["{0} saved on this device.", cleanName])) setName("");
  }

  function remove(contact: Contact) {
    const latest = readContacts(network);
    setBook(latest);
    if (latest.status === "available") saveBook(latest.contacts.filter(row => row.address !== contact.address), ["{0} removed.", contact.name]);
  }

  return (
    <aside className={s.panel} aria-labelledby="contacts-heading">
      <div className={s.panelHead}><BookOpen size={21} aria-hidden="true" /><h2 id="contacts-heading">{t("Saved contacts")}</h2></div>
      <p className={s.help}>{t("Keep trusted {0} references in this browser for your next transfer.", label)}</p>
      {book?.status === "unavailable" && <p className={s.storageWarning}>{t("This browser has blocked local storage. You can enter a trusted reference manually.")}</p>}
      {book?.status === "damaged" && <div className={s.storageWarning}>
        <p>{t("Your saved {0} contacts could not be read. You can still enter a reference manually.", label)}</p>
        <button type="button" className={s.smallAction} onClick={() => {
          if (readContacts(network).status === "damaged") saveBook([], ["Unreadable {0} contacts cleared.", label]);
          else setBook(readContacts(network));
        }}>{t("Clear unreadable contacts")}</button>
      </div>}
      {book?.status === "available" && <>
        {book.contacts.length ? <ul className={s.contactList}>
          {book.contacts.map(contact => <li className={s.contact} key={contact.address}>
            <div className={s.contactHead}><strong dir="auto">{contact.name}</strong>
              <button type="button" className={s.useContact} aria-label={t("Use {0} as the trusted reference", contact.name)} onClick={() => {
                onUse(contact);
                setNotice(["{0} loaded as the trusted reference.", contact.name]);
                setPendingRemoval(null);
              }}>{t("Use")}</button>
            </div>
            <code className={s.contactAddress} dir="ltr">{contact.address}</code>
            {pendingRemoval === contact.address ? <div className={s.removeActions}>
              <span>{t("Remove this contact?")}</span>
              <button type="button" onClick={() => remove(contact)}>{t("Remove")}</button>
              <button type="button" onClick={() => setPendingRemoval(null)}>{t("Keep")}</button>
            </div> : <button type="button" className={s.removeContact} aria-label={t("Remove {0}", contact.name)} onClick={() => setPendingRemoval(contact.address)}>
              <Trash2 size={13} aria-hidden="true" /> {t("Remove")}
            </button>}
          </li>)}
        </ul> : <p className={s.empty}>{t("No {0} contacts saved yet.", label)}</p>}
        <form className={s.saveForm} onSubmit={add}>
          <label htmlFor="recipient-contact-name">{t("Contact name")}</label>
          <input id="recipient-contact-name" value={name} onChange={e => { setName(e.target.value); setNotice(null); }}
            placeholder={t("e.g. Treasury")} maxLength={60} autoComplete="off" />
          <button type="submit" className={s.saveButton} disabled={!parsed.ok || !name.trim()}>
            <Plus size={16} aria-hidden="true" /> {t("Save trusted reference")}
          </button>
          {!parsed.ok && <p className={s.caption}>{t("Enter a valid trusted reference to save it.")}</p>}
        </form>
      </>}
      <p role="status" className={s.contactNotice}>{notice && t(...notice)}</p>
    </aside>
  );
}
