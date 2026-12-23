import { useEffect, useRef, useState, type ReactNode } from "react";
import { Camera } from "lucide-react";
import type { FeedbackAbout } from "../../../electron/feedback.mjs";
import { FEEDBACK_URL, openExternalLink } from "@/lib/app-links";
import { changeDraft, clearDraft, feedbackBridge, FEEDBACK_LIMITS, looksLikeEmail, pictureCanvas, sendDraft, useDraft, type Draft } from "@/lib/feedback";
import { t } from "@/lib/i18n";
import { FIELD_EDGE, SETTINGS_INPUT, SettingsField, SettingsLook } from "../SettingsPrimitives";
import { SettingsDialog } from "../settings/SettingsDialog";
import { CoverStep } from "./CoverStep";

const LINK = "cursor-pointer text-accent-text hover:underline focus-visible:underline";
/** Two frames for the panel to leave the page, and one for the window to have drawn it without. */
const drawnWithoutPanel = () => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 60))));

/** `knownEmail`: the signed-in account's, offered as a button and never filled in by itself. */
export function FeedbackDialog({ knownEmail, onClose }: { knownEmail: string | null; onClose: () => void }) {
  const draft = useDraft();
  const [about, setAbout] = useState<FeedbackAbout | null>(null);
  const [hidden, setHidden] = useState(false);
  const [shotFailed, setShotFailed] = useState(false);
  const [badEmail, setBadEmail] = useState(false);
  const [covering, setCovering] = useState<HTMLCanvasElement | null>(null);
  const shotButton = useRef<HTMLButtonElement>(null);
  const backToShot = useRef(false);
  useEffect(() => {
    let active = true;
    void feedbackBridge()?.about().then((next) => { if (active) setAbout(next); }, () => {});
    return () => { active = false; };
  }, []);
  useEffect(() => {
    if (covering || hidden || !backToShot.current) return;
    backToShot.current = false;
    shotButton.current?.focus();
  }, [covering, hidden]);

  const sending = draft.status === "sending";
  const offersEmail = knownEmail !== null && draft.email.trim() !== knownEmail;
  const close = () => {
    if (hidden || sending) return;
    if (covering) { backToShot.current = true; setCovering(null); return; }
    if (draft.status === "sent") clearDraft();
    onClose();
  };
  const take = async () => {
    setShotFailed(false);
    setHidden(true);
    try {
      await drawnWithoutPanel();
      const picture = await feedbackBridge()!.picture();
      setCovering(await pictureCanvas(new Uint8Array(picture)));
    } catch {
      setShotFailed(true);
    } finally {
      backToShot.current = true;
      setHidden(false);
    }
  };
  const coverMore = () => void pictureCanvas(draft.shot!.bytes).then((canvas) => { backToShot.current = true; setCovering(canvas); }, () => setShotFailed(true));
  const send = () => {
    const email = draft.email.trim();
    if (email && !looksLikeEmail(email)) { setBadEmail(true); return; }
    void sendDraft();
  };

  if (draft.status === "sent") {
    return <SettingsDialog key="sent" title={t("feedback.sent.title")} onClose={close}
      footer={<button type="button" data-autofocus="" className="ui-button ui-button-primary" onClick={close}>{t("common.done")}</button>}>
      <p role="status" className="text-[13px] leading-[18px] text-ink-secondary">{t("feedback.sent.body")}</p>
    </SettingsDialog>;
  }
  return <SettingsLook.Provider value={true}>
    <SettingsDialog title={t(covering ? "feedback.cover.title" : "feedback.title")} onClose={close} hidden={hidden} width={covering ? "picture" : "field"}
      footer={covering ? undefined : <>
        <button type="button" className="ui-button" disabled={sending} onClick={close}>{t("common.cancel")}</button>
        <button type="button" className="ui-button ui-button-primary" data-feedback-send="" disabled={sending || !about || !draft.message.trim()} onClick={send}>
          {t(sending ? "feedback.sending" : draft.problem ? "feedback.tryAgain" : "feedback.send")}
        </button>
      </>}>
      {covering ? <CoverStep canvas={covering} again={draft.shot !== null} onBack={close} onUse={(shot) => { changeDraft({ shot, problem: null }); backToShot.current = true; setCovering(null); }} /> : <>
        <SettingsField label={t("feedback.message")} hint={draft.message.length >= FEEDBACK_LIMITS.message ? <span role="status">{t("feedback.full")}</span> : undefined}>
          <textarea name="feedback" dir="auto" rows={5} maxLength={FEEDBACK_LIMITS.message} value={draft.message} disabled={sending} onChange={(event) => changeDraft({ message: event.target.value })}
            className={`min-h-[112px] w-full resize-none rounded-lg ${FIELD_EDGE} bg-app px-2 py-1.5 text-[13px] leading-5 text-ink focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-focus disabled:opacity-60`} />
        </SettingsField>
        <SettingsField label={t("feedback.email")} hint={badEmail || offersEmail ? <>
          {badEmail && <p role="alert" className="text-danger">{t("feedback.email.bad")}</p>}
          {offersEmail && <button type="button" className={LINK} disabled={sending} data-feedback-use-email="" onClick={() => { setBadEmail(false); changeDraft({ email: knownEmail! }); }}>{t("feedback.email.use", { email: knownEmail! })}</button>}
        </> : undefined}>
          <input name="feedback-email" type="email" dir="auto" autoComplete="off" spellCheck={false} maxLength={FEEDBACK_LIMITS.email} value={draft.email} disabled={sending} aria-invalid={badEmail || undefined}
            onChange={(event) => { setBadEmail(false); changeDraft({ email: event.target.value }); }} className={SETTINGS_INPUT} />
        </SettingsField>
        <div className="flex flex-col gap-1.5">
          <div className="text-[13px] font-medium leading-[18px] text-ink">{t("feedback.shot")}</div>
          {draft.shot ? <>
            <img src={draft.shot.url} alt={t("feedback.shot.alt")} width={draft.shot.width} height={draft.shot.height} className="h-auto max-h-44 w-auto max-w-full self-start rounded-lg border border-hairline" />
            <div className="flex gap-2">
              <button ref={shotButton} type="button" className="ui-button ui-button-sm" disabled={sending} onClick={coverMore}>{t("feedback.shot.cover")}</button>
              <button type="button" className="ui-button ui-button-sm" disabled={sending} data-shot-remove="" onClick={() => { changeDraft({ shot: null, problem: null }); requestAnimationFrame(() => shotButton.current?.focus()); }}>{t("feedback.shot.remove")}</button>
            </div>
          </> : <>
            <button ref={shotButton} type="button" className="ui-button self-start" disabled={sending} data-shot-take="" onClick={() => void take()}><Camera size={16} aria-hidden="true" />{t("feedback.shot.take")}</button>
            <div className="text-[12px] leading-4 text-ink-secondary">{t("feedback.shot.hint")}</div>
          </>}
          {shotFailed && <p role="alert" className="text-[12px] leading-4 text-danger">{t("feedback.shot.failed")}</p>}
        </div>
        <WhatGoes draft={draft} about={about} />
        {draft.problem && <p role="alert" data-feedback-problem={draft.problem} className="text-[13px] leading-[18px] text-danger">
          {t(`feedback.problem.${draft.problem}`)} {t("feedback.problem.kept")}{" "}
          <button type="button" className={LINK} onClick={() => void openExternalLink(FEEDBACK_URL)}>{t("feedback.problem.help")}</button>
        </p>}
      </>}
    </SettingsDialog>
  </SettingsLook.Provider>;
}

/** The whole request, in words. The website refuses anything that isn't on this list. */
function WhatGoes({ draft, about }: { draft: Draft; about: FeedbackAbout | null }) {
  const row = (name: string, value: ReactNode) => <div className="flex gap-3"><dt className="w-24 shrink-0 text-ink-secondary">{name}</dt><dd className="min-w-0 break-words text-ink">{value}</dd></div>;
  return (
    <section aria-label={t("feedback.goes")} data-feedback-goes="" className="flex flex-col gap-1.5 rounded-xl border border-hairline p-3 text-[12px] leading-4">
      <h3 className="text-[12px] font-medium leading-4 text-ink">{t("feedback.goes")}</h3>
      <dl className="flex flex-col gap-1">
        {row(t("feedback.goes.message"), t(draft.message.trim() ? "feedback.goes.message.written" : "feedback.goes.message.none"))}
        {row(t("feedback.goes.email"), draft.email.trim() || t("feedback.goes.none"))}
        {row(t("feedback.goes.shot"), t(draft.shot ? "feedback.goes.shot.added" : "feedback.goes.none"))}
        {row(t("feedback.goes.version"), about ? `Corso ${about.version}` : "…")}
        {row(t("feedback.goes.computer"), about ? `${about.os}, ${about.arch}` : "…")}
      </dl>
      <p className="text-ink-secondary">{t("feedback.goes.nothingElse")} {t("feedback.kept")}</p>
    </section>
  );
}
