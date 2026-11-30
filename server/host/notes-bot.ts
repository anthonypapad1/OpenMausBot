/** The bot that keeps notes brought in from other AIs: the Chief of Staff, else the person's default bot. */
export function notesBot(bots: ReadonlyArray<{ id: string; hidden?: boolean; chiefOfStaff?: boolean; defaultBot?: unknown }>): string | null {
  const here = bots.filter((bot) => !bot.hidden);
  return (here.find((bot) => bot.chiefOfStaff) ?? here.find((bot) => bot.defaultBot) ?? here[0])?.id ?? null;
}
