// Settings the frontend reads through useSettings(). They are defined in the
// same bb.settings.define call as the web settings (web/lookups.ts), so the
// plugin declares all of its settings once. The key matches
// SEND_DIRECTLY_SETTING in ui/LiveUi.tsx.
export const UI_SETTINGS = {
  sendDirectly: {
    type: "boolean",
    label: "Send button replies directly",
    description:
      "Off: a button or form in an inline UI puts its text in the message box, and you press Enter to send it. On: it sends the text at once and leaves the message box empty. Text you are already typing is never sent; the reply is added to it.",
    default: false,
  },
} as const;
