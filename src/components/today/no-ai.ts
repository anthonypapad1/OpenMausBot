import { useStoreSelector } from "@/state/store-select";
import { engineReady } from "../EngineLibrary";

/** No AI works yet, and this person can connect one here. An organization's shared server brings its own AI, so only this
 * computer or the person's own Cloud asks for one. */
export function useNoAi(): boolean {
  return useStoreSelector((state) => {
    const mine = window.ogb?.remoteClient?.active === false || (state.config?.cloudHome === true && !state.config.team);
    return mine && state.instances.length > 0 && !state.instances.some(engineReady);
  });
}
