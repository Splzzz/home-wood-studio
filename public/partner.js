const slot = document.getElementById('partner');
async function showPartner() {
  const response = await fetch(new URL('./partner.json', import.meta.url), {credentials:'omit'});
  if (!response.ok) return;
  const card = await response.json();
  if (!card || card.approved !== true || !['title','label','alt','image','url'].every(key =>
    typeof card[key] === 'string' && card[key].trim())) return;
  const url = new URL(card.url, location.origin);
  if (url.username || url.password || !(url.protocol === 'https:' || url.href === location.origin + '/#guide')) return;
  if (!/^\/public\/[a-z0-9-]+\.webp$/.test(card.image)) return;
  const img = new Image();
  img.alt = card.alt;
  img.src = card.image;
  await img.decode();
  const label = document.createElement('strong');
  label.textContent = card.label;
  const link = document.createElement('a');
  link.textContent = card.title;
  link.href = url.href;
  link.rel = 'sponsored noreferrer';
  slot.replaceChildren(label,img,link);
  slot.hidden = false;
}
showPartner().catch(() => {});
