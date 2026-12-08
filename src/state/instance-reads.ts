let reads = 0;

/** Numbers a read of the AI list as it starts. Several reads can be out at once (a sign-in finishing, its models
 * refreshing, the window coming back into focus), and their answers can come back in any order. */
export const askInstances = () => ++reads;

/** The AI list after an answer: one from an older read than the list shown is dropped, so it can't put back an AI's
 * state from before a sign-in. A list with no read number (sent back by a change the person made) is always taken. */
export function takeInstances<S extends { instances: unknown[]; instancesAsked: number }>(state: S, instances: S["instances"], asked?: number): S {
  if (asked !== undefined && asked < state.instancesAsked) return state;
  return { ...state, instances, instancesAsked: asked ?? state.instancesAsked };
}
