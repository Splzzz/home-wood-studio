import {ENGINE_VERSION, HINGED_BOX_ENGINE_VERSIONS, INSERTED_RAIL_ENGINE_VERSION, SLOTTED_LID_ENGINE_VERSION, SUPPORTED_ENGINE_VERSIONS, VARIABLE_SHELF_ENGINE_VERSION, SHELF_SPACING_ENGINE_VERSION, PROJECT_VERSION, TEMPLATES, generateProject, validateGeometry, validateParams} from '../geometry/engine.js';
import {buildPanelModel,PANEL_VERSIONS} from '../geometry/panels.js';

const DATABASE = 'home-wood-studio';
const STORE = 'projects';
const FORMAT = 'home-wood-studio';
const PARAMS = ['width','depth','height','thickness','dividers'];
export const DEFAULT_SHEET = Object.freeze({sheetWidth:600,sheetHeight:400,margin:5,gap:4,quantity:1});
const MATERIALS = ['birch','oak','walnut','mdf','cardboard','acrylic'];
const SNAPSHOT_TOLERANCE = 1e-7;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const CONTROLS = /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u;
export const MAX_PROJECT_BYTES = 1024 * 1024;

function failure(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function check(condition, message = 'Повреждена структура файла проекта.') {
  if (!condition) throw failure('FORMAT', message);
}

function record(value, keys) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).every(key => keys.includes(key));
}

function label(value, max = 100) {
  return typeof value === 'string' && value.trim().length > 0 &&
    value.length <= max && !CONTROLS.test(value);
}

function timestamp(value) {
  if (typeof value !== 'string' || value.length !== 24) return false;
  const time = Date.parse(value);
  return Number.isFinite(time) && new Date(time).toISOString() === value;
}

function sameVector(a,b) {
  return a.length === b.length && a.every((value,index) => Math.abs(value-b[index]) <= SNAPSHOT_TOLERANCE);
}

function sameRing(a,b) {
  return a.length === b.length && a.every((point,index) => sameVector(point,b[index]));
}

// Format 1 contains parametric templates with no manually edited contours.
function matchesTemplate(model) {
  const expected = generateProject(model.templateId, model.params, model.engineVersion);
  if (Object.keys(expected.params).some(key=>expected.params[key]!==model.params[key]) || expected.parts.length!==model.parts.length) return false;
  const parts = new Map(expected.parts.map(part => [part.id,part]));
  return model.parts.every(part => {
    const other = parts.get(part.id);
    return other && ['width','height','thickness'].every(key => Math.abs(part[key]-other[key]) <= SNAPSHOT_TOLERANCE)
      && ['origin','u','v','n'].every(key => sameVector(part.frame[key],other.frame[key]))
      && sameRing(part.outline,other.outline) && part.holes.length === other.holes.length
      && part.holes.every((ring,index) => sameRing(ring,other.holes[index]));
  });
}

function inspectModel(model) {
  check(record(model, ['engineVersion','projectVersion','units','templateId','params','parts']));
  if (!SUPPORTED_ENGINE_VERSIONS.includes(model.engineVersion) || model.projectVersion !== PROJECT_VERSION) {
    throw failure('VERSION', 'Версия геометрического ядра проекта не поддерживается. Для открытия используйте совместимую версию студии.');
  }
  const paramKeys=[...PARAMS];
  if ([VARIABLE_SHELF_ENGINE_VERSION,SHELF_SPACING_ENGINE_VERSION].includes(model.engineVersion)) paramKeys.push('shelves');
  if (model.engineVersion===SHELF_SPACING_ENGINE_VERSION) paramKeys.push('shelfSpacing');
  const hinged=HINGED_BOX_ENGINE_VERSIONS.includes(model.engineVersion);
  if (hinged) paramKeys.push('leaves');
  check(record(model.params, paramKeys) && paramKeys.every(key => Number.isFinite(model.params[key])), 'Неполные параметры изделия.');
  const parameterErrors = validateParams(model.templateId, model.params, model.engineVersion);
  check(parameterErrors.length === 0, parameterErrors[0]?.message);
  check(Array.isArray(model.parts) && model.parts.length > 0 && model.parts.length <= 32);
  let vertices = 0;
  // A locating tab or a finger recess adds four points to a full wall contour.
  let ringLimit = 256;
  if (model.engineVersion===ENGINE_VERSION && model.templateId==='lidded-box') ringLimit=260;
  if ([SLOTTED_LID_ENGINE_VERSION,INSERTED_RAIL_ENGINE_VERSION].includes(model.engineVersion)) ringLimit=276;
  if (hinged) ringLimit=286;
  const vertexLimit = model.templateId==='drawer-cabinet' ? 4000 : 2400;
  for (const part of model.parts) {
    check(record(part, ['id','name','width','height','thickness','frame','outline','holes']));
    check(typeof part.id === 'string' && /^[a-z][a-z0-9-]{0,47}$/.test(part.id) && label(part.name));
    check([part.width,part.height,part.thickness].every(value => Number.isFinite(value) && value > 0 && value <= 2500));
    check(record(part.frame, ['origin','u','v','n']));
    for (const key of ['origin','u','v','n']) {
      const vector = part.frame[key];
      check(Array.isArray(vector) && vector.length === 3 && vector.every(value => Number.isFinite(value) && Math.abs(value) <= 2500));
    }
    check(Array.isArray(part.holes) && part.holes.length <= 32);
    for (const ring of [part.outline, ...part.holes]) {
      check(Array.isArray(ring) && ring.length >= 3 && ring.length <= ringLimit);
      vertices += ring.length;
      check(vertices <= vertexLimit, 'В файле слишком много узлов контура.');
      check(ring.every(point => Array.isArray(point) && point.length === 2 &&
        point.every(value => Number.isFinite(value) && Math.abs(value) <= 2500)));
    }
  }
  const issues = validateGeometry(model);
  check(issues.length === 0, issues[0]?.message);
  check(matchesTemplate(model), 'Снимок деталей расходится с параметрами изделия. Проверьте исходный файл проекта.');
}

function sameSnapshot(value,expected) {
  if (expected===null || typeof expected!=='object') return value===expected;
  return value!==null && typeof value==='object' && Array.isArray(value)===Array.isArray(expected)
    && Object.keys(value).length===Object.keys(expected).length
    && Object.keys(expected).every(key=>Object.hasOwn(value,key) && sameSnapshot(value[key],expected[key]));
}

function inspectProject(project) {
  check(record(project, ['format','formatVersion','id','name','revision','createdAt','updatedAt','material','model','draft','sheet','sizingMode','kerf','panelThickness']));
  check(project.format === FORMAT, 'Выберите JSON-файл проекта Home Wood Studio.');
  const free=project.formatVersion===2 && project.model?.templateId==='free';
  if (project.formatVersion !== 1 && !free) throw failure('VERSION', 'Эта версия формата проекта пока не поддерживается.');
  check(typeof project.id === 'string' && UUID.test(project.id));
  check(label(project.name), 'Введите название проекта длиной до 100 символов.');
  check(Number.isSafeInteger(project.revision) && project.revision >= 0 && project.revision < Number.MAX_SAFE_INTEGER);
  check(timestamp(project.createdAt) && timestamp(project.updatedAt) && project.updatedAt >= project.createdAt);
  check(MATERIALS.includes(project.material), 'Материал проекта не распознан.');
  if (Object.hasOwn(project,'sheet')) {
    const sheet = project.sheet;
    const between = (value,min,max) => Number.isFinite(value) && value >= min && value <= max;
    check(record(sheet,Object.keys(DEFAULT_SHEET)) && between(sheet.sheetWidth,1,20000) && between(sheet.sheetHeight,1,20000)
      && between(sheet.margin,0,2000) && between(sheet.gap,0,2000) && Number.isInteger(sheet.quantity)
      && between(sheet.quantity,1,100), 'Проверьте размеры листа, отступы и количество изделий.');
  }
  if (Object.hasOwn(project,'kerf')) {
    check(Number.isFinite(project.kerf) && project.kerf>=0, 'Введите неотрицательную ширину реза в миллиметрах.');
  }
  if (Object.hasOwn(project,'panelThickness')) {
    const value=project.panelThickness;
    check(free && (value===null || (Number.isFinite(value) && value>=1 && value<=25)),
      'Введите толщину листа от 1 до 25 мм.');
  }
  const organizer = project.model?.templateId==='organizer';
  if (Object.hasOwn(project,'sizingMode')) {
    check(organizer && ['outer','cell'].includes(project.sizingMode), 'Режим размеров изделия не распознан.');
  }
  if (project.draft !== null) {
    const draftKeys = free ? ['panelThickness'] : project.sizingMode==='cell'
      ? ['cellWidth','cellDepth','height','thickness','dividers'] : PARAMS;
    check(record(project.draft, [...draftKeys,'kerf']) && Object.values(project.draft).every(value =>
      typeof value === 'string' && value.length <= 48 && !CONTROLS.test(value)), 'Черновик параметров повреждён.');
  }
  if (free) {
    const model=project.model;
    if (!PANEL_VERSIONS.includes(model.engineVersion) || model.projectVersion!==2) throw failure('VERSION','Версия генератора панелей не поддерживается.');
    check(Object.hasOwn(model,'source'));
    const expected=buildPanelModel(model.source,model.engineVersion);
    check(sameSnapshot(model,expected),'Снимок деталей расходится с описанием панелей.');
  } else inspectModel(project.model);
  return project;
}

function newId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, value => value.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-');
}

export function createProject(templateId = 'organizer', name, params = {}) {
  const model = templateId==='free' ? buildPanelModel() : generateProject(templateId, params);
  const date = new Date().toISOString();
  const title = name ?? (templateId==='free'?'Пустой проект':TEMPLATES.find(template => template.id === templateId).name);
  check(label(title), 'Введите название проекта длиной до 100 символов.');
  return {format:FORMAT,formatVersion:model.projectVersion,id:newId(),name:title.trim(),revision:0,
    createdAt:date,updatedAt:date,material:'birch',model,draft:null,sheet:{...DEFAULT_SHEET}};
}

function asNew(project, name) {
  check(label(name), 'Введите название проекта длиной до 100 символов.');
  const date = new Date().toISOString();
  return {...structuredClone(project),name:name.trim(),id:newId(),revision:0,createdAt:date,updatedAt:date};
}

export function duplicateProject(project, name) {
  inspectProject(project);
  return asNew(project, name ?? project.name.slice(0,90) + ' — копия');
}

export function projectFilename(name) {
  let stem = String(name ?? '').normalize('NFC').replace(/[^\p{L}\p{N} _-]+/gu, ' ')
    .replace(/\s+/gu, ' ').trim().slice(0,90).trim() || 'Проект';
  if (/^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/i.test(stem)) stem = 'Проект ' + stem;
  return stem + '.hws.json';
}

export function serializeProject(project) {
  return JSON.stringify(inspectProject(project));
}

export function parseProject(text) {
  if (typeof text !== 'string' || text.length > MAX_PROJECT_BYTES || new TextEncoder().encode(text).length > MAX_PROJECT_BYTES) {
    throw failure('SIZE', 'Размер файла проекта должен быть не больше 1 МБ.');
  }
  let value;
  try { value = JSON.parse(text.replace(/^\uFEFF/, '')); }
  catch { throw failure('FORMAT', 'Не удалось прочитать JSON. Проверьте, что файл сохранён целиком.'); }
  inspectProject(value);
  return asNew(value, value.name);
}

export async function importProjectFile(file) {
  if (!file || !Number.isSafeInteger(file.size) || file.size < 0 || file.size > MAX_PROJECT_BYTES) {
    throw failure('SIZE', 'Выберите файл проекта размером до 1 МБ.');
  }
  let text;
  try { text = await file.text(); }
  catch { throw failure('READ', 'Не удалось прочитать выбранный файл.'); }
  return parseProject(text);
}

function conflict() {
  return failure('CONFLICT', 'Проект был изменён или удалён в другой вкладке. Сохраните текущую работу отдельной копией или скачайте её в JSON.');
}

function revised(project, previous) {
  if ((previous?.revision ?? 0) !== project.revision) throw conflict();
  const time = Math.max(Date.now(), Date.parse(project.createdAt), previous ? Date.parse(previous.updatedAt) + 1 : 0);
  return {...project,revision:project.revision+1,updatedAt:new Date(time).toISOString(),
    createdAt:previous?.createdAt ?? project.createdAt};
}

const newestFirst = (a,b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id);

function memoryStore() {
  const projects = new Map();
  return {
    mode:'memory',
    warning:'Хранилище браузера недоступно. Пока эта вкладка открыта, изменения остаются в её памяти. Скачайте JSON перед закрытием.',
    async list() { return structuredClone([...projects.values()].sort(newestFirst)); },
    async get(id) { return structuredClone(projects.get(id) ?? null); },
    async save(project) {
      const saved = revised(structuredClone(inspectProject(project)), projects.get(project.id));
      projects.set(saved.id, saved);
      return structuredClone(saved);
    },
    async remove(id,revision) {
      if (!projects.has(id) || projects.get(id).revision !== revision) throw conflict();
      projects.delete(id);
    },
    close() {},
  };
}

function storageError(cause) {
  return cause?.name === 'QuotaExceededError'
    ? failure('QUOTA', 'Закончилось место в локальном хранилище. Скачайте проект в JSON.')
    : failure('STORAGE', 'Не удалось обратиться к локальному хранилищу. Скачайте проект в JSON и повторите попытку.');
}

function databaseStore(db) {
  db.onversionchange = () => db.close();
  let warning = '';
  const transaction = (mode, operation) => new Promise((resolve,reject) => {
    let tx, result, reason;
    try { tx = db.transaction(STORE,mode); }
    catch (error) { reject(storageError(error)); return; }
    tx.oncomplete = () => resolve(result);
    tx.onabort = () => reject(reason ?? storageError(tx.error));
    const done = value => { result = value; };
    const fail = error => { reason = error; tx.abort(); };
    operation(tx.objectStore(STORE),done,fail);
  });
  return {
    mode:'indexeddb', get warning() { return warning; },
    async list() {
      return transaction('readonly',(store,done) => {
        const read = store.getAll();
        read.onsuccess = () => {
          const valid = [];
          for (const project of read.result) {
            try { valid.push(inspectProject(project)); }
            catch { /* Keep the original record intact for a compatible reader. */ }
          }
          const skipped = read.result.length - valid.length;
          warning = skipped ? 'В хранилище есть проекты, которые эта версия студии не может открыть (' + skipped + '). Исходные записи сохранены.' : '';
          done(valid.sort(newestFirst));
        };
      });
    },
    async get(id) {
      return transaction('readonly',(store,done,fail) => {
        const read = store.get(id);
        read.onsuccess = () => {
          try { done(read.result ? inspectProject(read.result) : null); }
          catch (error) { fail(error); }
        };
      });
    },
    async save(project) {
      const input = structuredClone(inspectProject(project));
      return transaction('readwrite',(store,done,fail) => {
        const read = store.get(input.id);
        read.onsuccess = () => {
          try {
            if (read.result) inspectProject(read.result);
            const saved = revised(input, read.result);
            store.put(saved);
            done(saved);
          } catch (error) { fail(error); }
        };
      });
    },
    async remove(id, revision) {
      return transaction('readwrite',(store,done,fail) => {
        const read = store.get(id);
        read.onsuccess = () => {
          if (!read.result || read.result.revision !== revision) { fail(conflict()); return; }
          store.delete(id);
          done(undefined);
        };
      });
    },
    close() { db.close(); },
  };
}

export async function openProjectStore(factory) {
  try {
    const source = factory === undefined ? globalThis.indexedDB : factory;
    if (!source) return memoryStore();
    const db = await new Promise((resolve,reject) => {
      const request = source.open(DATABASE,1);
      let blocked = false;
      request.onblocked = () => { blocked = true; reject(storageError()); };
      request.onerror = () => reject(storageError(request.error));
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE, {keyPath:'id'});
      };
      request.onsuccess = () => { if (blocked) request.result.close(); else resolve(request.result); };
    });
    return databaseStore(db);
  } catch { return memoryStore(); }
}
