import { h, popover } from './dom.js';
const seg = new Intl.Segmenter('en', { granularity: 'grapheme' });
const split = (s) => [...seg.segment(s)].map((x) => x.segment);
const SETS = [
  ['😀', 'Faces', '😀😃😄😁😆😅🤣😂🙂🙃😉😊😇🥰😍🤩😘😗😚😋😛😜🤪😝🤗🤭🤫🤔🤐🤨😐😑😶😏😒🙄😬😌😔😪🤤😴😷🤒🤕🤢🤮🥵🥶🥴😵🤯🤠🥳😎🤓🧐😕😟🙁😮😯😲😳🥺😦😧😨😰😥😢😭😱😖😣😞😓😩😫🥱😤😡😠🤬😈💀💩🤡👻👽🤖'],
  ['👍', 'Gestures', '👋🤚✋🖖👌🤌🤏✌️🤞🤟🤘🤙👈👉👆👇☝️👍👎✊👊🤛🤜👏🙌👐🤲🤝🙏✍️💅🤳💪👀🧠👶🧒👦👧🧑👨👩🧓👴👵🙋🙆🙅🤷🤦🙇🚶🏃💃🕺👨‍👩‍👧👪'],
  ['❤️', 'Hearts', '❤️🧡💛💚💙💜🖤🤍🤎💔❣️💕💞💓💗💖💘💝💟💯💢💥💫💦💤💬💭✨⭐🌟🔥🎉🎊🎈🎁🏆🥇🎂🪔🎆🎇'],
  ['🐶', 'Nature', '🐶🐱🐭🐹🐰🦊🐻🐼🐨🐯🦁🐮🐷🐸🐵🐔🐧🐦🦆🦅🦉🐺🐴🦄🐝🦋🐌🐞🐢🐍🐙🐠🐬🐳🐘🦚🌵🌲🌴🌱🍀🌷🌹🌺🌸🌼🌻☀️🌙⛅🌧️⛈️❄️🌈🌊'],
  ['🍕', 'Food', '🍎🍊🍋🍌🍉🍇🍓🍒🥭🍍🥥🥝🍅🥑🌶️🌽🥕🧄🍞🥐🧀🍳🥞🍗🍔🍟🍕🌭🥪🌮🥗🍝🍜🍛🍚🍣🍤🥟🍦🍩🍪🍰🧁🍫🍬🍿☕🍵🥤🧋🍺🍻🥂🍷'],
  ['⚽', 'Activities', '⚽🏀🏏🏈⚾🎾🏐🏓🏸🥊🏋️🚴🏊🧘🎮🎲🎯🎳🎤🎧🎸🎹🥁🎬🎨📚✈️🚗🚕🚌🏍️🚲🚆🚀⛵🏠🏢🏖️🏝️⛰️🗽🎡'],
  ['✅', 'Symbols', '✅❌❓❗‼️⚠️🚫🔔🔕🎵🎶➕➖➡️⬅️⬆️⬇️🔄🆗🆕🔝💡📌📍📎🔒🔓🔑🔗📱💻⌚📷📞✉️📅📝📊💰💳🛒⏰⏳♻️'],
];
export function emojiPicker(anchor, onPick) {
  const grid = h('div.emoji-grid');
  const tabs = h('div.emoji-tabs', { role: 'tablist' });
  const show = (i) => {
    [...tabs.children].forEach((t, j) => t.setAttribute('aria-selected', String(i === j)));
    grid.replaceChildren(...split(SETS[i][2]).map((e) => h('button', { type: 'button', 'aria-label': e, onclick: () => onPick(e) }, e)));
    grid.scrollTop = 0;
  };
  tabs.append(...SETS.map(([e, name], i) => h('button', { type: 'button', role: 'tab', title: name, 'aria-label': name, onclick: () => show(i) }, e)));
  const el = h('div.emoji', tabs, grid);
  show(0);
  return popover(el, anchor);
}
export const onlyEmoji = (s) => s.length < 40 && /^(?:\p{Extended_Pictographic}|\p{Emoji_Component}|\s)+$/u.test(s) && /\p{Extended_Pictographic}/u.test(s) && split(s.replace(/\s/g, '')).length <= 3;
