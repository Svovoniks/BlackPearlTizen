// The built-in sample catalog needs no network, accounts or local library.
function sampleArt(index, label = '') {
  const c = document.createElement('canvas');
  c.width = label ? 420 : 960;
  c.height = label ? 620 : 540;
  const ctx = c.getContext('2d');
  const h = (index * 47 + 190) % 360;
  const sky = ctx.createLinearGradient(0, 0, 0, c.height);
  sky.addColorStop(0, 'hsl(' + h + ',50%,32%)');
  sky.addColorStop(0.65, 'hsl(' + ((h + 55) % 360) + ',62%,78%)');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.fillStyle = '#fff4d8';
  ctx.beginPath();
  ctx.arc(c.width * (0.22 + (index % 5) * 0.12), 130 + (index % 3) * 26, 53, 0, Math.PI * 2);
  ctx.fill();
  for (let i = 0; i < 5; i++) {
    ctx.beginPath();
    ctx.moveTo(0, c.height);
    for (let x = 0; x <= c.width; x += 4) {
      const y =
        c.height * (0.44 + 0.1 * i) + 45 * Math.sin(x / 115 + i + index) + 18 * Math.cos(x / 53 - index * i);
      ctx.lineTo(x, y);
    }
    ctx.lineTo(c.width, c.height);
    ctx.fillStyle = 'hsl(' + h + ',35%,' + (45 - i * 9) + '%)';
    ctx.fill();
  }
  if (label) {
    ctx.fillStyle = 'white';
    ctx.font = 'bold 37px Georgia';
    ctx.fillText(label, 24, c.height - 60, c.width - 48);
  }
  return c.toDataURL('image/jpeg').split(',')[1];
}
const fixtures = window.fixture;
fixtures.images ||= {};
fixtures.items ||= Array.from({ length: 32 }, (_, i) => ({
  id: 'a' + i,
  title:
    ['Low Tide', 'Westward', 'Blue Hour', 'First Snow', 'Under Glass', 'October', 'Solstice', 'The Hills'][i % 8] +
    ' ' +
    (Math.floor(i / 8) + 1),
  year: 2025 - (i % 20),
  category: i < 18 ? 1 : i < 26 ? 2 : 3,
  length: i >= 18 && i < 26 ? 3 : 90 + i * 3,
  overview: 'A photographer returns home to trace an unfinished journey across the coast.'
}));
for (const item of fixtures.items) fixtures.images[item.id] ||= sampleArt(Number(item.id.slice(1)), item.title);
fixtures.scene ||= 'data:image/jpeg;base64,' + sampleArt(8);
if (fixtures.credits) {
  const credit = document.createElement('meta');
  credit.name = 'artwork-credits';
  credit.content = fixtures.credits;
  document.head.appendChild(credit);
}
