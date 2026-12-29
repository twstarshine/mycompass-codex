// The codex' web page: the same lists, pages and demonstrations as MyCompass' windows (src/compass/java/dev/mycompass/codex).
// Every text and number comes from data.json, which dev/tools/web/build.sh makes from the mod.
// Modules of one build only: without the version a phone could keep an old one beside a new page
const BUILD = document.body.dataset.build;
const {bundle, movies, drop, Body, Spell} = await import(`./stage.js?v=${BUILD}`);

const page = document.getElementById('page');
const data = await fetch(`data.json?v=${BUILD}`).then(answer => answer.ok ? answer.json() : Promise.reject(new Error(answer.status))).catch(problem => {
  page.firstElementChild.textContent = '讀取失敗，請檢查網路後重新整理。';
  throw problem;
});
document.getElementById('version').textContent = `・MyCompass ${data.version}`;

const ICON = 16, ELEMENT = 9, THUMBNAIL = 96;
const WEAPON_ICONS = 0, CRYSTAL_ICONS = data.weapons.length, ELEMENT_ICONS = CRYSTAL_ICONS + data.crystals.length;
const LONG_NAMES = {fire: '火焰魔法', ice: '冰凍魔法', storm: '風暴魔法', thunder: '雷暴魔法', earth: '土石魔法', void: '虛空魔法'};
const ATTACKS = ['melee', 'projectile', 'explosion', 'fire', 'ice', 'storm', 'thunder', 'earth', 'void'];
const LEVELS = ['0', 'I', 'II', 'III', 'IV', 'V'];
const SHORTER_A_LEVEL = 0.04;
const TICKS_A_SECOND = 20, REST = 14, SLOW = 0.35;

// ---- words ----

/** A text of the mod: "%s" in turn, "%%" a percent sign. */
function words(key, ...values) {
  return data.words[key].replace(/%s|%%/g, found => found === '%%' ? '%' : String(values.shift()));
}

const number = value => value.toFixed(2).replace(/\.?0+$/, '');
/** As exact as a measured number can be. */
const about = value => number(value < 10 ? Math.round(value * 10) / 10 : Math.round(value));
const element = key => data.elements.findIndex(one => one.key === key);

// ---- elements of the page ----

/** Never HTML from a text: what comes from outside (the ratings) stays a text. */
function h(tag, options = {}, ...children) {
  const made = document.createElement(tag);
  for (const [key, value] of Object.entries(options)) {
    if (key.startsWith('on')) {
      made.addEventListener(key.slice(2), value);
    } else if (key === 'class') {
      made.className = value;
    } else if (value !== null && value !== undefined && value !== false) {
      made.setAttribute(key, value === true ? '' : value);
    }
  }
  made.append(...children.flat(2).filter(child => child !== null && child !== undefined && child !== ''));
  return made;
}

/** One square of a sheet of pictures, `part` of its `cell` pixels wide, shown `size` wide. */
function sprite(file, columns, index, cell, part, size) {
  const made = h('span', {class: cell === THUMBNAIL ? 'sprite' : 'sprite pixels', 'aria-hidden': 'true'});
  const scale = size / part;
  Object.assign(made.style, {
    width: `${size}px`, height: `${size}px`, backgroundImage: `url("${file}?v=${BUILD}")`,
    backgroundSize: `${columns * cell * scale}px auto`,
    backgroundPosition: `${-(index % columns) * cell * scale}px ${-Math.floor(index / columns) * cell * scale}px`,
  });
  return made;
}

const icon = (index, size) => sprite('icons.png', data.icons, index, ICON, ICON, size);
const thing = (index, size) => sprite('things.png', data.things, index, THUMBNAIL, THUMBNAIL, size);
const thumbnail = (index, size) => sprite('mobs.png', data.thumbnails, index, THUMBNAIL, THUMBNAIL, size);
const elementIcon = key => sprite('icons.png', data.icons, ELEMENT_ICONS + element(key), ICON, ELEMENT, 18);

function elements(keys) {
  const names = keys.map(key => data.elements[element(key)].name).join('');
  return h('span', {class: 'elements', role: 'img', 'aria-label': `${names}屬性`}, keys.map(elementIcon));
}

function picture(made, size) {
  const box = h('span', {class: 'picture'}, made);
  Object.assign(box.style, {width: `${size}px`, height: `${size}px`});
  return box;
}

function row(link, shown, name, below, end = '') {
  return h('a', {class: 'row', href: link}, shown, h('span', {class: 'texts'}, name, below), end);
}

/** Back to the list it was opened from (its own or one of the chests'), at the place it was; to `list` when the page was opened by its address. */
function back(list) {
  return h('a', {class: 'back', href: list, onclick: event => {
    if (cameFrom === list || cameFrom?.startsWith('#/chests')) {
      event.preventDefault();
      history.back();
    }
  }}, '‹ ', words('back'));
}

// ---- 怪物, 友好生物 ----

const health = monster => monster.low === monster.high ? `${monster.low}` : `${monster.low}～${monster.high}`;
const zoneTitle = zone => h('h2', {class: 'zone'}, words('kinds.zone', zone.first, zone.last, zone.name));

function floors(id) {
  const monster = data.monsters[id];
  return id === 'mimic' ? words('kinds.mimic') : monster.elite ? words('kinds.elite', monster.last) : words('kinds.floors', monster.first, monster.last);
}

function monsterRow(id) {
  const monster = data.monsters[id];
  return row(`#/mob/${id}`, picture(thumbnail(monster.picture, 56), 56), h('span', {class: 'name'}, monster.name),
    h('span', {class: 'below'}, h('span', {class: monster.elite ? 'gold' : 'faint'}, floors(id)), monster.helps ? h('span', {class: 'warn'}, `　${words('helps.short')}`) : ''),
    h('span', {class: 'end'}, words('health.short', health(monster))));
}

function mobs() {
  title(words('mobs'));
  return [h('h1', {}, words('mobs')),
    ...data.zones.flatMap(zone => [zoneTitle(zone), h('div', {class: 'list'}, zone.monsters.map(monsterRow))]),
    h('h2', {class: 'zone'}, words('kinds.exit')), h('div', {class: 'list'}, monsterRow('mimic'))];
}

/** "近戰（物理）、魔法"; for none the text of `key` + "none". */
const joined = (key, values) => values.length === 0 ? words(`${key}none`) : values.map(value => words(key + value)).join(words('and'));

function mob(id) {
  const monster = data.monsters[id];
  if (!monster) {
    return null;
  }
  title(monster.name);
  const level = taken => taken === 0 ? 'immune' : taken < 100 ? 'resists' : taken > 100 ? 'weak' : 'normal';
  return [back('#/mobs'), h('h1', {}, monster.name),
    h('div', {class: 'look'}, turning(id, 'body', monster.name), h('div', {class: 'texts'},
      h('p', {class: monster.elite ? 'gold' : 'faint'}, floors(id)),
      h('p', {}, words(monster.first === monster.last ? 'health' : 'health.range', health(monster))),
      h('p', {}, words(monster.alone ? 'ways.alone' : 'ways', joined('way.', monster.ways))),
      h('p', {class: monster.bonuses.length ? 'on' : 'dim'}, words('bonuses', joined('bonus.', monster.bonuses))))),
    h('p', {class: 'dim'}, words(`mob.${id}`)),
    monster.helps ? h('p', {class: 'warn'}, words('helps', words(`helps.${id}`))) : '',
    h('h2', {}, words('resist')),
    h('div', {class: 'cells'}, monster.taken.map((taken, i) => h('div', {class: `cell ${level(taken)}`},
      h('span', {class: 'what'}, element(ATTACKS[i]) < 0 ? '' : elementIcon(ATTACKS[i]), words(`attack.${ATTACKS[i]}`)),
      h('b', {}, words(`taken.${level(taken)}`, taken))))),
    monster.taken.includes(0) ? h('p', {class: 'note'}, words('immune.note')) : ''];
}

function creatures() {
  title(words('creatures'));
  return [h('h1', {}, words('creatures')), ...data.zones.flatMap((zone, index) => [zoneTitle(zone),
    h('div', {class: 'list'}, data.creatures.filter(one => one.zone === index).map(one => row(`#/creature/${one.id}`,
      picture(thumbnail(one.picture, 56), 56), h('span', {class: 'name'}, one.name),
      h('span', {class: 'below faint'}, words('kinds.floors', zone.first, zone.last)),
      h('span', {class: `end ${one.rarity}`}, words(`rarity.${one.rarity}`)))))])];
}

function creature(id) {
  const one = data.creatures.find(creature => creature.id === id);
  if (!one) {
    return null;
  }
  title(one.name);
  const zone = data.zones[one.zone];
  return [back('#/creatures'), h('h1', {}, one.name),
    h('div', {class: 'look'}, turning(`creature_${id}`, 'body', one.name), h('div', {class: 'texts'},
      h('p', {class: 'faint'}, words('kinds.floors', zone.first, zone.last)),
      h('p', {}, words('zone', zone.name)),
      h('p', {class: one.rarity}, words('rarity', words(`rarity.${one.rarity}`))),
      h('p', {class: 'dim'}, words('creature.friendly')), h('p', {class: 'dim'}, words('creature.bottle')),
      one.shiny ? '' : h('p', {class: 'dim'}, words('creature.shiny')))),
    ...one.shiny ? [h('h2', {class: 'shiny'}, words('creature.shiny.title')),
      h('div', {class: 'look'}, turning(`creature_${id}`, 'shiny', one.shiny), h('div', {class: 'texts'},
        h('p', {class: 'shiny-name'}, one.shiny), h('p', {class: 'dim'}, words('creature.shiny.look'))))] : []];
}

/** The creature that turns by itself, or with a finger. */
function turning(name, look, label) {
  const canvas = h('canvas', {class: 'body', role: 'img', 'aria-label': label});
  let yaw = 32, held = null, body = null;
  canvas.addEventListener('pointerdown', event => {
    held = event.clientX;
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('pointermove', event => {
    if (held !== null) {
      yaw += (event.clientX - held) * 0.8;
      held = event.clientX;
    }
  });
  for (const end of ['pointerup', 'pointercancel']) {
    canvas.addEventListener(end, () => { held = null; });
  }
  const loaded = loadOnce(`mobs/${name}`);
  loaded.then(from => { body = new Body(from, look); }).catch(problem => console.warn(problem));
  animate(passed => {
    if (body) {
      yaw += held === null && !still.matches ? passed * 0.045 : 0;
      body.draw(canvas, yaw);
    }
  });
  return canvas;
}

// ---- 武器, 魔力水晶 ----

const chosen = {tab: 'all', text: {weapons: '', crystals: ''}, odds: {weapons: '', crystals: ''}};
/** What the players gave, by weapon: [stars together, players]; null while it is not known. */
let ratings = null;

async function readRatings() {
  const answer = await (await fetch(`${data.ratings}?v=1`)).json();
  if (answer.ok) {
    ratings = answer.weapons;
    document.querySelectorAll('[data-rating]').forEach(shown => { shown.textContent = rating(shown.dataset.rating); });
  }
}

function rating(key) {
  const [sum, count] = ratings?.[key] ?? [0, 0];
  return count > 0 ? words('weapon.rating', (sum / count).toFixed(1), count) : words('weapon.rating.none');
}

const typed = text => text.toLowerCase().split(/[\s、,，]+/).filter(Boolean);
const elementWords = keys => keys.map(key => `${data.elements[element(key)].name}屬性\n${LONG_NAMES[key]}`).join('\n');
const weaponWords = weapon => [weapon.name, weapon.key.replaceAll('_', ' '), ...weapon.skills.map(skill => skill.name), ...weapon.tags, elementWords(weapon.elements)].join('\n').toLowerCase();
const crystalWords = crystal => [crystal.name, crystal.key.replaceAll('_', ' '), elementWords(crystal.elements)].join('\n').toLowerCase();

function weaponRow(weapon) {
  return row(`#/weapon/${weapon.key}`, picture(icon(WEAPON_ICONS + data.weapons.indexOf(weapon), 48), 56),
    h('span', {class: 'name'}, weapon.name, elements(weapon.elements)),
    h('span', {class: 'below gold', 'data-rating': weapon.key}, rating(weapon.key)));
}

const energyRange = crystal => words(crystal.elements.length === 1 ? 'crystal.range.one' : 'crystal.range', data.energy[0], data.energy.at(-1));

function crystalRow(crystal) {
  return row(`#/crystal/${crystal.key}`, picture(icon(CRYSTAL_ICONS + data.crystals.indexOf(crystal), 48), 56),
    h('span', {class: 'name'}, crystal.name, elements(crystal.elements)), h('span', {class: 'below dim'}, energyRange(crystal)));
}

function weapons() {
  title(words('weapons'));
  const list = h('div', {class: 'list'});
  const search = h('input', {class: 'search', type: 'search', enterkeyhint: 'search', autocomplete: 'off', maxlength: 40});
  const tabs = [['all', words('weapon.all')], ...data.elements.map(one => [one.key, one.name]), ['crystals', words('crystals')]];
  const buttons = tabs.map(([key, name]) => h('button', {type: 'button', onclick: () => {
    chosen.tab = key;
    show();
  }}, element(key) < 0 ? '' : elementIcon(key), name));
  const kind = () => chosen.tab === 'crystals' ? 'crystals' : 'weapons';
  function show() {
    const crystals = kind() === 'crystals';
    buttons.forEach((button, i) => button.setAttribute('aria-pressed', tabs[i][0] === chosen.tab));
    search.placeholder = words(crystals ? 'crystal.search' : 'weapon.search');
    search.setAttribute('aria-label', search.placeholder);
    if (search.value !== chosen.text[kind()]) {
      search.value = chosen.text[kind()];
    }
    const wanted = typed(chosen.text[kind()]);
    const fits = text => wanted.every(word => text.includes(word));
    const found = crystals ? data.crystals.filter(one => fits(crystalWords(one))).map(crystalRow)
      : data.weapons.filter(one => (chosen.tab === 'all' || one.elements.includes(chosen.tab)) && fits(weaponWords(one))).map(weaponRow);
    list.replaceChildren(...found.length ? found : [h('p', {class: 'state'}, words(crystals ? 'crystal.none' : 'weapon.none'))]);
  }
  search.addEventListener('input', () => {
    chosen.text[kind()] = search.value;
    show();
  });
  show();
  return [h('h1', {}, words('weapons')), h('div', {class: 'tabs'}, buttons), search, h('div', {class: 'tabs'}), list];
}

function weapon(key) {
  const index = data.weapons.findIndex(one => one.key === key);
  if (index < 0) {
    return null;
  }
  const one = data.weapons[index];
  title(one.name);
  const levels = {efficiency: 0, overclocking: 0};
  const times = one.skills.map(() => h('p', {class: 'times faint'}));
  function shorten() {
    one.skills.forEach((skill, i) => {
      const charge = skill.charge * (1 - SHORTER_A_LEVEL * levels.overclocking);
      const cooldown = skill.cooldown * (1 - SHORTER_A_LEVEL * levels.efficiency);
      times[i].textContent = [words('weapon.cost', skill.cost), charge > 0 ? words('weapon.charge', number(charge)) : words('weapon.charge.none'),
        ...cooldown > 0 ? [words('weapon.cooldown', number(cooldown))] : []].join(words('and'));
      times[i].classList.toggle('faster', charge < skill.charge || cooldown < skill.cooldown);
    });
  }
  const slider = id => {
    const output = h('output', {}, LEVELS[0]);
    return h('label', {}, words(`weapon.${id}`), h('input', {type: 'range', min: 0, max: 5, value: 0, oninput: event => {
      levels[id] = Number(event.target.value);
      output.textContent = LEVELS[levels[id]];
      shorten();
    }}), output);
  };
  shorten();
  const where = held('weapons', key);
  return [back('#/weapons'),
    h('div', {class: 'look'}, picture(icon(WEAPON_ICONS + index, 80), 96), h('div', {class: 'texts'}, h('h1', {}, one.name),
      h('p', {}, words('weapon.elements'), elements(one.elements)), h('p', {}, words('weapon.tags', one.tags.join(words('and')))),
      h('p', {class: 'gold', 'data-rating': key}, rating(key)),
      where.length ? h('button', {class: 'jump', type: 'button', onclick: () => where[0].scrollIntoView({behavior: still.matches ? 'auto' : 'smooth'})}, heldLine('weapons', key), ' ›') : '')),
    h('div', {class: 'enchantments'}, slider('efficiency'), slider('overclocking')),
    h('p', {class: 'note'}, words('weapon.enchantments')),
    ...one.skills.map((skill, i) => h('section', {class: 'skill'},
      h('div', {class: 'skill-head'}, h('h2', {}, words('weapon.stage', i + 1, skill.name), ' ', elements(skill.elements)),
        skill.view ? h('a', {class: 'button', href: `#/weapon/${key}/${i + 1}`}, words('weapon.show')) : ''),
      times[i], h('p', {class: 'on'}, words('weapon.tags', skill.tags.join(words('and')))), h('p', {class: 'dim'}, skill.text),
      skill.hits ? h('p', {class: 'dim'}, words('weapon.hits', skill.hits)) : '',
      ...skill.damage.length ? [h('p', {class: 'faint'}, words('weapon.floors', data.floors)),
        h('div', {class: 'stars'}, skill.damage.map(([first, last], star) => h('div', {}, h('div', {class: 'gold'}, words('weapon.stars', star + 1)),
          words('weapon.range', about(first), about(last)))))] : [])),
    h('p', {class: 'note'}, words('weapon.note')), h('p', {class: 'note'}, '想評分或看其他玩家的評論，請用 MyCompass 模組裡的武器圖鑑。'), ...where];
}

function crystal(key) {
  const index = data.crystals.findIndex(one => one.key === key);
  if (index < 0) {
    return null;
  }
  const one = data.crystals[index];
  title(one.name);
  return [back('#/weapons'),
    h('div', {class: 'look'}, picture(icon(CRYSTAL_ICONS + index, 80), 96), h('div', {class: 'texts'}, h('h1', {}, one.name),
      h('p', {}, words('weapon.elements'), one.elements.map(part => [h('span', {class: 'whole'}, elements([part]), data.elements[element(part)].name), ' '])),
      h('p', {class: 'dim'}, words('crystal.use')))),
    h('table', {}, h('thead', {}, h('tr', {}, h('th', {}), data.energy.map((_, star) => h('th', {scope: 'col'}, words('weapon.stars', star + 1))))),
      h('tbody', {}, one.elements.map(part => h('tr', {}, h('td', {}, elements([part]), ` ${data.elements[element(part)].name}`), data.energy.map(energy => h('td', {}, energy)))))),
    h('p', {class: 'note'}, words('crystal.note')), ...held('crystals', key)];
}

// ---- 開箱機率 ----

const chests = (part = '', tier = 'mythic') => {
  const pages = {'': chestsAll, weapons: () => chestList('weapons', tier), crystals: () => chestList('crystals', tier), others: () => chestOthers(tier), floors: chestFloors};
  if (!Object.hasOwn(pages, part) || !chestOf(tier)) {
    return null;
  }
  const parts = {'': '總覽', weapons: words('chest.list.weapons'), crystals: words('chest.list.crystals'), others: words('chest.rest'), floors: words('chest.floors')};
  title(part ? `${words('chests')}：${parts[part]}` : words('chests'));
  return [h('h1', {}, words('chests')), h('div', {class: 'tabs links'}, Object.entries(parts).map(([key, name]) =>
    h('a', {href: key ? `#/chests/${key}` : '#/chests', 'aria-current': key === part ? 'page' : null}, name))), ...pages[part]()];
};

const SORTS = ['weapons', 'crystals'];
const chestOf = key => data.chests.tiers.find(one => one.key === key);
const rarity = chest => words(`rarity.${chest.key}`);
const chestName = chest => words('chest.of', rarity(chest));
const many = count => count.toLocaleString('en-US');
/** The chests a weapon or a crystal was in. */
const chestsWith = (sort, key) => data.chests.tiers.filter(chest => Object.hasOwn(chest[sort], key));

/** As the mod's ChestOdds rounds: three digits after the point under one percent, an even last digit when it lies in the middle. */
function percent(count, all) {
  const value = count / all * 100, places = value < 1 ? 3 : 2, steps = value * 10 ** places;
  if (Number.isInteger(value * 16) && steps % 1 === 0.5) {
    return `${(2 * Math.round(steps / 2) / 10 ** places).toFixed(places)}%`;
  }
  return count === 0 ? '—' : count === all ? '100%' : `${value.toFixed(places)}%`;
}

/** A line a chest or a floor ({name, color, link, odds}; the second half of a name is left out on a phone), a column a star and one for all of them; `every`: with how many chests that is for one. */
function oddsTable(lines, every = true) {
  return h('table', {class: 'odds'},
    h('thead', {}, h('tr', {}, h('td', {}), data.energy.map((_, star) => h('th', {scope: 'col'}, words('weapon.stars', star + 1))), h('th', {scope: 'col', class: 'all'}, words('chest.all')))),
    h('tbody', {}, lines.map(({name: [first, ...rest], color = '', link, odds}) => h('tr', {},
      h('th', {scope: 'row'}, link ? h('a', {class: color, href: link}, first, h('span', {class: 'long'}, rest), ' ›') : h('span', {class: color}, first), every ? h('small', {}, words('chest.every')) : ''),
      odds.map(([count, chance, one]) => h('td', {class: count ? '' : 'none'}, chance, every && count ? h('small', {}, one) : ''))))));
}

/** A line for each of these chests, each leading to what else is in it. */
const chestTable = (chests, sort, odds) => oddsTable(chests.map(chest => ({name: chestName(chest).split(/(?=寶箱)/), color: chest.key, link: `#/chests/${sort}/${chest.key}`, odds: odds(chest)})));

function chestsAll() {
  const {tiers, floors, each} = data.chests;
  const omni = data.crystals.find(one => one.key === data.chests.omni);
  const best = chestsWith('crystals', omni.key)[0].crystals[omni.key];
  const all = best.at(-1), five = best.at(-2);
  return [h('p', {class: 'dim'}, words('chest.about', ...floors, many(each), many(data.chests.chests * tiers.length))),
    h('div', {class: 'chests'}, tiers.map(chest => h('a', {href: `#/chests/weapons/${chest.key}`}, thing(chest.picture, 72), h('span', {class: chest.key}, chestName(chest))))),
    ...SORTS.flatMap(sort => [h('h2', {}, words(`chest.${sort}`)), chestTable(tiers, sort, chest => chest.stars[sort])]),
    h('p', {class: 'note'}, words('chest.cells', many(data.chests.chests))),
    h('section', {class: 'omni'}, h('a', {class: 'omni-head', href: `#/crystal/${omni.key}`}, picture(icon(CRYSTAL_ICONS + data.crystals.indexOf(omni), 48), 56), h('h2', {}, omni.name, ' ', elements(omni.elements))),
      h('p', {}, words('chest.omni', many(data.chests.chests), many(all[0]), all[1], all[2], many(five[0]), five[2])),
      chestTable(chestsWith('crystals', omni.key), 'crystals', chest => chest.crystals[omni.key])),
    h('h2', {}, words('chest.notes')),
    h('ul', {class: 'notes'}, [words('chest.note.one', many(data.chests.chests * tiers.length)), words('chest.note.magic', tiers.map(chest => `${rarity(chest)} ${chest.magic}`).join(words('and'))),
      words('chest.note.never', many(data.chests.chests)), ...['few', 'floors', 'guess', 'limits'].map(id => words(`chest.note.${id}`))].map(text => h('li', {}, text.replace(/^・/, ''))))];
}

/** The four chests to choose from, the best one first; the one before is not kept for the way back. */
const chestTabs = (part, tier) => h('div', {class: 'tabs links four'}, data.chests.tiers.toReversed().map(chest =>
  h('a', {href: `#/chests/${part}/${chest.key}`, 'aria-current': chest.key === tier ? 'true' : null, onclick: beside}, thing(chest.picture, 28), h('span', {class: chest.key}, chestName(chest)))));

function chestList(sort, tier) {
  const chest = chestOf(tier);
  const crystals = sort === 'crystals';
  const list = h('div');
  const search = h('input', {class: 'search', type: 'search', enterkeyhint: 'search', autocomplete: 'off', maxlength: 40,
    placeholder: words(crystals ? 'crystal.search' : 'weapon.search'), 'aria-label': words(crystals ? 'crystal.search' : 'weapon.search')});
  search.value = chosen.odds[sort];
  /** Which chests have it, or of how many elements it is. */
  const group = one => {
    const names = chestsWith(sort, one.key).map(rarity);
    return crystals ? words(`chest.elements.${one.elements.length}`) : words(names.length === 1 ? 'chest.group.only' : 'chest.group.both', names.join(words('and')));
  };
  const made = one => {
    const odds = chest[sort][one.key];
    const index = crystals ? CRYSTAL_ICONS + data.crystals.indexOf(one) : WEAPON_ICONS + data.weapons.indexOf(one);
    return h('a', {class: 'odds-row', href: `#/${crystals ? 'crystal' : 'weapon'}/${one.key}`}, picture(icon(index, 32), 40), h('span', {class: 'name'}, one.name, elements(one.elements)),
      h('span', {class: 'total'}, h('b', {}, odds.at(-1)[1]), h('small', {}, words('chest.one_in', odds.at(-1)[2]))),
      h('span', {class: 'stars'}, odds.slice(0, -1).map(([count, chance], star) => h('span', {class: count ? '' : 'none'}, h('span', {class: 'gold'}, words('weapon.stars', star + 1)), chance))));
  };
  function show() {
    chosen.odds[sort] = search.value;
    const wanted = typed(search.value);
    const found = data[sort].filter(one => Object.hasOwn(chest[sort], one.key) && wanted.every(word => (crystals ? crystalWords : weaponWords)(one).includes(word)));
    const sum = some => some.reduce((all, one) => all + chest[sort][one.key].at(-1)[0], 0);
    list.replaceChildren(...found.length ? [...Map.groupBy(found, group)].flatMap(([name, some]) => [
      h('h2', {class: 'zone'}, words(`chest.group.${sort}`, name, some.length, percent(sum(some), data.chests.chests), percent(sum(some), data.chests.chests * some.length))),
      h('div', {class: 'list'}, some.map(made))]) : [h('p', {class: 'state'}, words(crystals ? 'crystal.none' : 'weapon.none'))]);
  }
  search.addEventListener('input', show);
  show();
  return [chestTabs(sort, tier), search, list];
}

function chestOthers(tier) {
  const {floors, each} = data.chests;
  return [chestTabs('others', tier), h('p', {class: 'note'}, words('chest.rest.note', many(each))),
    h('table', {class: 'odds rest'}, h('thead', {}, h('tr', {}, h('td', {}), floors.map(floor => h('th', {scope: 'col'}, words('chest.floor', floor))))),
      h('tbody', {}, chestOf(tier).others.map(other => h('tr', {}, h('th', {scope: 'row'}, h('span', {class: 'item'},
        picture(other.icon === undefined ? thing(other.thing, 38) : icon(other.icon, 32), 40), other.name)),
      other.floors.map(([count, chance, pieces]) => h('td', {class: count ? '' : 'none'}, chance, count ? h('small', {}, words('chest.rest.pieces', pieces)) : ''))))))];
}

function chestFloors() {
  const {tiers, floors, each} = data.chests;
  return [h('p', {}, words('chest.floors.alike')), h('p', {class: 'note'}, words('chest.floors.note', many(each))),
    ...tiers.toReversed().flatMap(chest => SORTS.flatMap(sort => [h('h2', {class: chest.key}, words(`chest.floors.${sort}`, chestName(chest))),
      oddsTable(floors.map((floor, at) => ({name: [words('chest.floor', floor)], odds: chest.floors[sort][at]})), false)]))];
}

/** "開箱：傳說 1.31%、神話 4.05%". */
const heldLine = (sort, key) => words('chest.line', chestsWith(sort, key).map(chest => `${rarity(chest)} ${chest[sort][key].at(-1)[1]}`).join(words('and')));

/** On the page of a weapon or a crystal: which chests hold it; nothing when none did. */
function held(sort, key) {
  const chests = chestsWith(sort, key);
  const never = data.chests.tiers.filter(chest => !chests.includes(chest));
  return chests.length ? [h('h2', {class: 'zone where'}, words('chest.where')), chestTable(chests, sort, chest => chest[sort][key]),
    h('p', {class: 'note'}, words('chest.cells.page', many(data.chests.chests)), never.length ? words('chest.never', never.map(rarity).join(words('and'))) : '')] : [];
}

// ---- 技能演示 ----

const settings = {
  sound: localStorage.getItem('sound') !== 'off',
  volume: Number(localStorage.getItem('volume') ?? 0.6),
};
let audio = null, loudness = null;
const buffers = new Map();

/** A browser plays sounds only after a touch: called with every one. */
function wake() {
  const Audio = window.AudioContext ?? window.webkitAudioContext;
  if (!Audio) {
    return;
  }
  if (!audio) {
    audio = new Audio();
    loudness = audio.createGain();
    loudness.gain.value = settings.volume;
    loudness.connect(audio.destination);
  }
  if (audio.state !== 'running') {
    audio.resume().catch(() => {});
  }
}

document.addEventListener('click', wake, true);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    audio?.suspend().catch(() => {});
  } else {
    audio?.resume().catch(() => {});
  }
});

function sound(id) {
  if (!buffers.has(id)) {
    buffers.set(id, fetch(`sounds/${id}.mp3?v=${BUILD}`).then(answer => {
      if (!answer.ok) {
        throw new Error(`${id}: ${answer.status}`);
      }
      return answer.arrayBuffer();
    }).then(bytes => {
      wake();
      return audio.decodeAudioData(bytes);
    }));
    // Asked again next time
    buffers.get(id).catch(() => buffers.delete(id));
  }
  return buffers.get(id);
}

function demonstration(key, stage) {
  const one = data.weapons.find(weapon => weapon.key === key);
  const index = Number(stage) - 1;
  const skill = one?.skills[index];
  if (!skill?.view) {
    return null;
  }
  title(`${skill.name}｜${one.name}`);
  const canvas = h('canvas', {role: 'img', 'aria-label': words('weapon.demonstration', skill.name)});
  const state = h('p', {class: 'state', role: 'status'}, words('weapon.demonstration.loading'));
  const progress = h('div');
  const events = skill.sounds ? skill.sounds.split('|').map(line => ({tick: Number(line.split(' ')[0]), id: line.split(' ')[1]})) : [];
  const ready = new Map();
  let playing = [], spell = null, tick = 0, heard = -1, paused = false, slow = false;

  const quiet = () => {
    playing.forEach(source => source.stop());
    playing = [];
  };
  const hear = until => {
    for (const event of events) {
      if (event.tick > heard && event.tick <= until && settings.sound && ready.has(event.id) && audio?.state === 'running') {
        const source = audio.createBufferSource();
        source.buffer = ready.get(event.id);
        source.connect(loudness);
        source.onended = () => { playing = playing.filter(other => other !== source); };
        source.start();
        playing.push(source);
      }
    }
    heard = until;
  };
  const again = () => {
    quiet();
    tick = 0;
    heard = -1;
  };

  Promise.all([loadOnce(`spells/${key}`), movies(`spells/${key}`, BUILD),
    ...[...new Set(events.map(event => event.id))].map(id => sound(id).then(buffer => ready.set(id, buffer)).catch(problem => console.warn(problem)))])
    .then(([from, all]) => {
      spell = new Spell(from, all[index], skill.view);
      state.remove();
    }).catch(problem => {
      console.warn(problem);
      state.textContent = '演示讀取失敗，請檢查網路後重新整理。';
    });

  animate(passed => {
    if (!spell) {
      return;
    }
    if (!paused) {
      tick += Math.min(passed, 132) / 1000 * TICKS_A_SECOND * (slow ? SLOW : 1);
      if (tick >= spell.movie.end + REST) {
        again();
      }
      hear(tick);
    }
    spell.draw(canvas, tick);
    progress.style.transform = `scaleX(${Math.min(1, tick / spell.movie.end)})`;
  }, quiet);

  const pause = h('button', {type: 'button', onclick: () => {
    paused = !paused;
    pause.textContent = words(paused ? 'weapon.play' : 'weapon.pause');
    if (paused) {
      quiet();
    }
  }}, words('weapon.pause'));
  const slower = h('button', {type: 'button', 'aria-pressed': 'false', onclick: () => {
    slow = !slow;
    slower.setAttribute('aria-pressed', slow);
  }}, words('weapon.slow'));
  const loud = h('button', {type: 'button', 'aria-pressed': `${settings.sound}`, onclick: () => {
    settings.sound = !settings.sound;
    localStorage.setItem('sound', settings.sound ? 'on' : 'off');
    loud.setAttribute('aria-pressed', settings.sound);
    if (!settings.sound) {
      quiet();
    }
  }}, words('weapon.sound'));
  const volume = h('label', {class: 'volume'}, '音量', h('input', {type: 'range', min: 0, max: 1, step: 0.05, value: settings.volume, oninput: event => {
    settings.volume = Number(event.target.value);
    localStorage.setItem('volume', settings.volume);
    if (loudness) {
      loudness.gain.value = settings.volume;
    }
  }}));
  return [back(`#/weapon/${key}`), h('h1', {}, words('weapon.demonstration', skill.name), ' ', elements(skill.elements)),
    h('div', {class: 'stage'}, canvas, state), h('div', {class: 'progress'}, progress),
    h('div', {class: 'controls'}, loud, slower, pause, h('button', {type: 'button', onclick: () => {
      again();
      paused = false;
      pause.textContent = words('weapon.pause');
    }}, words('weapon.again'))), volume,
    h('p', {class: 'note'}, '用貓域的材質包畫的示意，地上一格是一個方塊；左邊是施放的人，右邊是被打的對象。沒有聲音時，點一下畫面，並確認手機沒有開靜音。'),
    one.skills.length > 1 ? h('div', {class: 'others'}, one.skills.map((other, i) => i === index || !other.view ? ''
      : h('a', {class: 'button', href: `#/weapon/${key}/${i + 1}`, onclick: beside}, words('weapon.stage', i + 1, other.name)))) : ''];
}

// ---- what is open ----

const still = matchMedia('(prefers-reduced-motion: reduce)');
let running = [], leaving = [], last = 0;

/** Calls `draw` with the milliseconds passed for as long as the page is open, then `left`. */
function animate(draw, left = () => {}) {
  running.push(draw);
  leaving.push(left);
}

function tell(now) {
  const passed = last ? now - last : 0;
  last = now;
  for (const draw of running) {
    try {
      draw(passed);
    } catch (problem) {
      console.error(problem);
      running = running.filter(other => other !== draw);
    }
  }
  requestAnimationFrame(tell);
}
requestAnimationFrame(tell);

/** The files of the page that is open, and of the one before: going back and forth loads nothing again. */
const loaded = new Map();
function loadOnce(name) {
  const known = loaded.get(name);
  const loading = known ?? bundle(name, BUILD);
  loaded.delete(name);
  loaded.set(name, loading);
  if (!known) {
    loading.catch(() => loaded.delete(name));
  }
  while (loaded.size > 4) {
    const [oldest, from] = loaded.entries().next().value;
    loaded.delete(oldest);
    from.then(drop, () => {});
  }
  return loading;
}

function title(text) {
  document.title = `${text}｜MyCompass 迷宮圖鑑`;
}

const BOOKS = {mobs: 'mobs', mob: 'mobs', creatures: 'creatures', creature: 'creatures', weapons: 'weapons', weapon: 'weapons', crystal: 'weapons', chests: 'chests'};
const PAGES = {mobs, mob, creatures, creature, weapons, weapon: (key, stage) => stage ? demonstration(key, stage) : weapon(key), crystal, chests};
const scrolled = new Map();
let open = null, cameFrom = null, instead = false;
history.scrollRestoration = 'manual';

/** Opens a link in place of the page that is open: back leads to where that one was opened from. */
function beside(event) {
  event.preventDefault();
  instead = true;
  location.replace(event.currentTarget.href);
}

/** The page of an address; null when there is none. */
function made(name, parts) {
  try {
    return Object.hasOwn(PAGES, name) ? PAGES[name](...parts) : null;
  } catch (problem) {
    console.error(problem);
    return null;
  }
}

function route(event) {
  const address = location.hash || '#/mobs';
  const before = scrollY;
  if (open) {
    scrolled.set(open, scrollY);
  }
  leaving.forEach(left => left());
  running = [];
  leaving = [];
  const [name, ...parts] = address.slice(2).split('/');
  const shown = made(name, parts) ?? [h('p', {class: 'state'}, '找不到這一頁。'), h('p', {class: 'state'}, h('a', {class: 'button', href: '#/mobs'}, words('mobs')))];
  page.replaceChildren(...shown.filter(Boolean));
  document.querySelectorAll('nav a').forEach(link => {
    if (link.dataset.book === BOOKS[name]) {
      link.setAttribute('aria-current', 'page');
    } else {
      link.removeAttribute('aria-current');
    }
  });
  const list = ['mobs', 'creatures', 'weapons', 'chests'].includes(name);
  const stays = instead && list;
  cameFrom = instead ? cameFrom : open;
  instead = false;
  open = address;
  // A list is where it was left, another chest's where this one was; every other page begins at its top
  scrollTo(0, stays ? before : list || cameFrom?.startsWith(`${address}/`) ? scrolled.get(address) ?? 0 : 0);
  if (event) {
    page.focus({preventScroll: true});
  }
}

addEventListener('hashchange', route);
route();
readRatings().catch(problem => console.warn('no ratings now', problem));
