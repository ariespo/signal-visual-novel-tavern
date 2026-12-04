export async function updateOpeningPlayerName({ getLastMessageId, getChatMessages, setChatMessages, isCurrent }) {
  if (!isCurrent() || getLastMessageId() !== 0) return false;

  const opening = getChatMessages(0, { role: 'assistant', include_swipes: true })[0];
  if (opening?.message_id !== 0 || opening.role !== 'assistant' || opening.is_hidden) return false;
  const first = opening.swipes?.[0];
  if (typeof first !== 'string') return false;

  const personalized = first.includes('嗯？哟，雄太！') ? first.replaceAll('雄太', '{{user}}') : first;
  if (!personalized.includes('嗯？哟，{{user}}！')) return false;
  const message = personalized.replace('呀……！雄、{{user}}哥哥下午好', '呀……！{{user}}哥哥下午好');
  if (message === first) return false;
  // A message patch targets the active swipe. Update the array only when a different swipe is active.
  const patch = (opening.swipe_id ?? 0) === 0
    ? { message_id: 0, message }
    : { message_id: 0, swipes: [message, ...opening.swipes.slice(1)] };
  if (!isCurrent() || getLastMessageId() !== 0) return false;
  // The native renderer resolves first-message macros in-place. The game refreshes its own view.
  await setChatMessages([patch], { refresh: 'none' });
  return true;
}
