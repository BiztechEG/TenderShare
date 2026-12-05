// Shared by every post template (CNT-03, CNT-15): fits the post's text after the font has loaded. Text is never cut
// inside a word, so a number or a date is shown whole or not at all; what cannot be shown that way is a problem and
// the post is not made. The template marks:
//   .hook   the title, when the post has one: smaller (down to data-min px, 44 by default) until it takes data-max lines (3 by default;
//           data-max-story in a story), no word is wider than its line and the page fits, then whole words dropped from
//           its end, with "…"
//   .one    a one-line text that may lose whole words (a badge)
//   .v      a value never cut (a city, a date): smaller (down to data-min px, 24), then wrapped between its words
//   .v.cut  a value that may be cut (an archive's sector name): as .v, then cut from its end letter by letter
//           with "…" until it fits, so one long name never costs the day's post (RV22-03)
//   .zone   a part of the page: none may overlap another or leave the page
//   .box    a part whose content must fit inside it
//   .site   the site's address: kept inside its zone, else the post is refused (RV63-04)
// Returns { titleLines, problems }; titleLines is 0 without a title.
window.fitPost = () => {
  const problems = [];
  const px = (el) => parseFloat(getComputedStyle(el).fontSize);
  const lines = (el) => Math.round(el.clientHeight / parseFloat(getComputedStyle(el).lineHeight));
  const wide = (el) => el.scrollWidth > el.clientWidth + 1;
  const shrink = (el, to, tooBig) => {
    for (let size = px(el); tooBig() && size > to; size -= 1) el.style.fontSize = `${size - 1}px`;
  };
  // Drops whole words from the end, with "…", until the text fits.
  const dropWords = (el, name, tooBig) => {
    const words = el.textContent.trim().split(' ');
    while (tooBig() && words.length > 1) {
      words.pop();
      el.textContent = `${words.join(' ')} …`;
    }
    if (tooBig()) problems.push(`the ${name} does not fit`);
  };
  const all = (selector) => [...document.querySelectorAll(selector)].filter((el) => el.offsetParent !== null || el === document.body);
  const overflowing = () => all('.box').some((box) => box.scrollHeight > box.clientHeight + 1);
  const outside = (el, around) => {
    const [r, z] = [el.getBoundingClientRect(), around.getBoundingClientRect()];
    return r.left < z.left - 1 || r.right > z.right + 1;
  };
  const spilling = () => all('.site').some((site) => outside(site, site.closest('.zone') ?? document.body));
  const overlapping = () => {
    const page = { width: innerWidth, height: innerHeight };
    const rects = all('.zone').map((el) => el.getBoundingClientRect());
    if (rects.some((r) => r.top < -1 || r.left < -1 || r.bottom > page.height + 1 || r.right > page.width + 1)) return true;
    return rects.some((a, i) => rects.slice(i + 1).some((b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1));
  };
  const crowded = () => overflowing() || overlapping() || spilling();

  for (const el of all('.one')) {
    shrink(el, Number(el.dataset.min || 22), () => wide(el));
    dropWords(el, 'badge', () => wide(el));
  }
  // Cuts letters from the end, with "…", until the text fits.
  const dropLetters = (el, tooBig) => {
    let text = el.textContent.trim();
    while (tooBig() && text.length > 1) {
      text = text.slice(0, -1).trim();
      el.textContent = `${text}…`;
    }
  };
  for (const value of all('.v')) {
    shrink(value, Number(value.dataset.min || 24), () => wide(value));
    if (wide(value)) value.classList.add('wrap');
    if (wide(value) && value.classList.contains('cut')) dropLetters(value, () => wide(value));
    if (wide(value)) problems.push(`the value "${value.textContent}" does not fit`);
  }

  const hook = document.querySelector('.hook');
  if (hook) {
    const most = Number((document.body.classList.contains('story') && hook.dataset.maxStory) || hook.dataset.max || 3);
    // A word wider than the line is never broken inside itself (RV63-04): it makes the hook too big.
    const hookTooBig = () => lines(hook) > most || wide(hook) || crowded();
    shrink(hook, Number(hook.dataset.min || 44), hookTooBig);
    dropWords(hook, 'title', hookTooBig);
  }
  if (crowded()) problems.push("the post's parts do not fit its page");
  return { titleLines: hook ? lines(hook) : 0, problems };
};
