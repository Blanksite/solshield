"use client";

import { useEffect, useState, type FormEvent } from "react";
import { BookOpen, Plus, Trash2 } from "lucide-react";
import { validateRecipientAddress, type RecipientNetwork } from "@/lib/recipient-check";
import { contactKey, contactLimit, persistContacts, readContacts, validContactName, type Contact, type ContactBook } from "./contacts";
import s from "./recipient-check.module.css";

type Props = { network: RecipientNetwork; reference: string; onUse: (contact: Contact) => void };

export default function ContactPanel({ network, reference, onUse }: Props) {
  const [book, setBook] = useState<ContactBook | null>(null);
  const [name, setName] = useState("");
  const [notice, setNotice] = useState("");
  const [pendingRemoval, setPendingRemoval] = useState<string | null>(null);
  const label = network === "solana" ? "Solana" : "EVM";
  const parsed = validateRecipientAddress(network, reference);

  useEffect(() => {
    const refresh = () => setBook(readContacts(network));
    const onStorage = (event: StorageEvent) => {
      if (event.key === contactKey(network) || event.key === null) {
        refresh();
        setPendingRemoval(null);
        setNotice("");
      }
    };
    refresh();
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [network]);

  function saveBook(contacts: Contact[], success: string) {
    if (persistContacts(network, contacts)) {
      setBook({ status: "available", contacts });
      setNotice(success);
      setPendingRemoval(null);
      return true;
    }
    setBook(readContacts(network));
    setNotice("Your browser could not save this change. You can still compare addresses.");
    return false;
  }

  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleanName = name.trim();
    const latest = readContacts(network);
    setBook(latest);
    if (latest.status !== "available" || !parsed.ok) return;
    if (!validContactName(cleanName)) {
      setNotice("Enter a contact name using 1–60 visible characters.");
      return;
    }
    const existing = latest.contacts.find(contact => contact.address === parsed.address);
    if (existing) {
      setNotice("This reference is already saved as " + existing.name + ".");
      return;
    }
    if (latest.contacts.length >= contactLimit) {
      setNotice("Your " + label + " address book is full. Remove a contact to save another.");
      return;
    }
    const next = [...latest.contacts, { name: cleanName, address: parsed.address }];
    if (saveBook(next, cleanName + " saved on this device.")) setName("");
  }

  function remove(contact: Contact) {
    const latest = readContacts(network);
    setBook(latest);
    if (latest.status === "available") saveBook(latest.contacts.filter(row => row.address !== contact.address), contact.name + " removed.");
  }

  return (
    <aside className={s.panel} aria-labelledby="contacts-heading">
      <div className={s.panelHead}><BookOpen size={21} aria-hidden="true" /><h2 id="contacts-heading">Saved contacts</h2></div>
      <p className={s.help}>Keep trusted {label} references in this browser for your next transfer.</p>
      {book?.status === "unavailable" && <p className={s.storageWarning}>This browser has blocked local storage. You can enter a trusted reference manually.</p>}
      {book?.status === "damaged" && <div className={s.storageWarning}>
        <p>Your saved {label} contacts could not be read. You can still enter a reference manually.</p>
        <button type="button" className={s.smallAction} onClick={() => {
          if (readContacts(network).status === "damaged") saveBook([], "Unreadable " + label + " contacts cleared.");
          else setBook(readContacts(network));
        }}>Clear unreadable contacts</button>
      </div>}
      {book?.status === "available" && <>
        {book.contacts.length ? <ul className={s.contactList}>
          {book.contacts.map(contact => <li className={s.contact} key={contact.address}>
            <div className={s.contactHead}><strong dir="auto">{contact.name}</strong>
              <button type="button" className={s.useContact} aria-label={"Use " + contact.name + " as the trusted reference"} onClick={() => {
                onUse(contact);
                setNotice(contact.name + " loaded as the trusted reference.");
                setPendingRemoval(null);
              }}>Use</button>
            </div>
            <code className={s.contactAddress} dir="ltr">{contact.address}</code>
            {pendingRemoval === contact.address ? <div className={s.removeActions}>
              <span>Remove this contact?</span>
              <button type="button" onClick={() => remove(contact)}>Remove</button>
              <button type="button" onClick={() => setPendingRemoval(null)}>Keep</button>
            </div> : <button type="button" className={s.removeContact} aria-label={"Remove " + contact.name} onClick={() => setPendingRemoval(contact.address)}>
              <Trash2 size={13} aria-hidden="true" /> Remove
            </button>}
          </li>)}
        </ul> : <p className={s.empty}>No {label} contacts saved yet.</p>}
        <form className={s.saveForm} onSubmit={add}>
          <label htmlFor="recipient-contact-name">Contact name</label>
          <input id="recipient-contact-name" value={name} onChange={e => { setName(e.target.value); setNotice(""); }}
            placeholder="e.g. Treasury" maxLength={60} autoComplete="off" />
          <button type="submit" className={s.saveButton} disabled={!parsed.ok || !name.trim()}>
            <Plus size={16} aria-hidden="true" /> Save trusted reference
          </button>
          {!parsed.ok && <p className={s.caption}>Enter a valid trusted reference to save it.</p>}
        </form>
      </>}
      <p role="status" className={s.contactNotice}>{notice}</p>
    </aside>
  );
}
