(() => {
  const meter = document.querySelector('#rh-meter');
  const level = document.querySelector('#rh-level');
  const counts = document.querySelector('#rh-counts');
  const score = document.querySelector('#rh-score');
  // Each group fills one beat except the half note, which spans two.
  const groups = ['quarter', 'half', 'eighths', 'sixteenths'];
  let measures;
  function generate() {
    measures = Array.from({length: 8}, () => {
      const notes = [];
      let left = Number(meter.value);
      while (left) {
        const choices = groups.slice(0, Number(level.value)).filter(g => left > 1 || g !== 'half');
        const group = choices[Math.floor(Math.random() * choices.length)];
        notes.push(group);
        left -= group === 'half' ? 2 : 1;
      }
      return notes;
    });
    draw();
  }

  function measure(notes, index) {
    const width = 352 / Number(meter.value);
    let beat = 1;
    let ink = '<path stroke="currentColor" d="M0 62H400 M399 40V82 M1 40V82"/>';
    ink += '<text x="17" y="55" font-size="23" font-weight="bold">' + meter.value + '<tspan x="17" y="78">4</tspan></text>';
    for (const group of notes) {
      const n = group === 'sixteenths' ? 4 : group === 'eighths' ? 2 : 1;
      const start = 44 + (beat - 1) * width;
      const labels = n === 4 ? [beat,'e','&amp;','a'] : [beat,'&amp;'];
      for (let i = 0; i < n; i++) {
        const x = start + i * width / n;
        ink += `<ellipse cx="${x}" cy="62" rx="7" ry="4.5" transform="rotate(-22 ${x} 62)" stroke="currentColor" stroke-width="2" fill="${group === 'half' ? 'white' : 'currentColor'}"/>
          <path stroke="currentColor" stroke-width="2" d="M${x+6} 61V21"/>`;
        if (counts.checked) ink += `<text x="${x}" y="99">${labels[i]}</text>`;
      }
      for (let beams = n; beams > 1; beams /= 2) {
        ink += `<rect x="${start+5}" y="${beams === 2 ? 21 : 29}" width="${width*(n-1)/n+2}" height="5"/>`;
      }
      if (group === 'half' && counts.checked) ink += `<text x="${start+width}" y="99">(${beat+1})</text>`;
      beat += group === 'half' ? 2 : 1;
    }
    return `<svg viewBox="0 0 400 110" role="img" aria-label="Measure ${index+1}, ${meter.value}/4: ${notes.join(', ')}" text-anchor="middle" fill="currentColor">${ink}</svg>`;
  }
  function draw() { score.innerHTML = measures.map(measure).join(''); }
  meter.onchange = level.onchange = document.querySelector('#rh-new').onclick = generate;
  counts.onchange = draw;
  document.querySelector('#rh-print').onclick = () => window.print();
  generate();
})();
