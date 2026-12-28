const PREVIEW_TYPE = 'image-paste-preview';

/**
 * Scope the send override to the upstream plugin; never mutate the shared API.
 * @param {import('@earendil-works/pi-coding-agent').ExtensionAPI} pi
 * @returns {import('@earendil-works/pi-coding-agent').ExtensionAPI}
 */
export function createSafeImagePasteAPI(pi) {
  // Covers both busy sendMessage previews and idle before_agent_start previews,
  // including previews restored from history. Leave persisted UI messages intact.
  pi.on('context', (event) => ({
    messages: event.messages.filter(
      (message) => !(message.role === 'custom' && message.customType === PREVIEW_TYPE),
    ),
  }));

  /** @type {typeof pi.sendMessage} */
  const sendMessage = (message, options) => pi.sendMessage(
    message,
    message.customType === PREVIEW_TYPE ? { ...options, triggerTurn: false } : options,
  );

  return new Proxy(pi, {
    get(target, property, receiver) {
      return property === 'sendMessage' ? sendMessage : Reflect.get(target, property, receiver);
    },
  });
}
