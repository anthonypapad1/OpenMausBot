/** What a workspace at its bot limit answers: the limit, and what the person can do about it. */
export const botLimitRefusal = (max: number): string =>
  `This workspace already has ${max} Desks, the most one workspace holds (Desks in the archive count too). ` +
  "To add another, delete a Desk you no longer need, or create the new Desks in another workspace.";
