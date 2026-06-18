import { Bot, Keyboard } from '@maxhub/max-bot-api';
import fs from 'fs';
import path from 'path';

const bot = new Bot(f9LHodD0cOILPCKdsqXKXIH_tTvjXgrXqGGst6EUel7BmFEwk44qv_S1ZWXGELhkSEleuTgezMbRi0rSFyQw);

// ─── Константы ────────────────────────────────────────────────────────────────

const API_BASE = 'https://petrsu.egipti.com/api/v2';
const DAYS_RU = ['Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота'];
const DB_FILE = './users.json';

const ADMIN_IDS = [
  290951102,
  290951102,
];

// ─── База данных пользователей (JSON-файл) ────────────────────────────────────

function loadUsers() {
  try {
    if (fs.existsSync(DB_FILE)) {
      return JSON.parse(fs.readFileSync(DB_FILE, 'utf-8'));
    }
  } catch {}
  return {};
}

function saveUsers(db) {
  try {
    fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2), 'utf-8');
  } catch (e) {
    console.error('Ошибка сохранения БД:', e);
  }
}

function getUserGroup(userId) {
  const db = loadUsers();
  return db[userId]?.group || null;
}

function setUserGroup(userId, group) {
  const db = loadUsers();
  if (!db[userId]) db[userId] = {};
  db[userId].group = group;
  db[userId].updatedAt = new Date().toISOString();
  saveUsers(db);
}

function isNewUser(userId) {
  const db = loadUsers();
  return !db[userId];
}

function registerUser(userId) {
  const db = loadUsers();
  if (!db[userId]) {
    db[userId] = { registeredAt: new Date().toISOString() };
    saveUsers(db);
  }
}

// ─── Вспомогательные функции ──────────────────────────────────────────────────

async function fetchJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

async function getCurrentWeek() {
  try {
    const data = await fetchJson(`${API_BASE}/week`);
    return data.week;
  } catch {
    return 'numerator';
  }
}

function getTodayIndex() {
  const day = new Date().getDay();
  return day === 0 ? -1 : day - 1;
}

function getTomorrowIndex() {
  const day = new Date().getDay();
  if (day === 0 || day === 6) return 0;
  return day;
}

async function getFTIGroups() {
  const groups = await fetchJson(`${API_BASE}/groups`);
  const result = { 1: [], 2: [], 3: [], 4: [], 5: [] };
  for (const [number, name] of Object.entries(groups)) {
    if (number.length === 5 && number.startsWith('2')) {
      const course = parseInt(number[2]);
      if (course >= 1 && course <= 5) result[course].push({ number, name });
    }
  }
  for (const course of Object.keys(result)) {
    result[course].sort((a, b) => a.number.localeCompare(b.number));
  }
  return result;
}

function getMoscowDateStr(offsetDays = 0) {
  const now = new Date(Date.now() + 3 * 60 * 60 * 1000 + offsetDays * 86400000);
  return now.toISOString().slice(0, 10);
}

// Получить день недели (0=пн..5=сб) из строки YYYY-MM-DD
function getDayIndexFromDate(dateStr) {
  const d = new Date(dateStr + 'T12:00:00Z');
  const day = d.getUTCDay(); // 0=вс
  return day === 0 ? -1 : day - 1;
}

// ─── Хранилища ────────────────────────────────────────────────────────────────

const cancelledLessons = {}; // 'YYYY-MM-DD_GROUP_LESSONNUM' → true
const adminCancelState = {}; // userId → { date, group }
const surveysStorage = [];
let surveyIdCounter = 1;
const awaitingSurveyInput = new Set();

// ─── Форматирование расписания ────────────────────────────────────────────────

function cancelKey(date, group, lessonNum) {
  return `${date}_${group}_${lessonNum}`;
}

function formatLesson(lesson, index, group, dateStr) {
  const lessonNum = index + 1;
  const cancelled = cancelledLessons[cancelKey(dateStr, group, String(lessonNum))];
  const lines = [];
  if (cancelled) {
    lines.push(`❌ Пара №${lessonNum} — ОТМЕНЕНА`);
    lines.push(`📚 ${lesson.title}`);
  } else {
    lines.push(`🕐 ${lesson.start_time}–${lesson.end_time} | Пара №${lessonNum}`);
    lines.push(`📚 ${lesson.title}`);
    if (lesson.type) lines.push(`📌 ${lesson.type}`);
    if (lesson.lecturer && lesson.lecturer.trim()) lines.push(`👤 ${lesson.lecturer}`);
    if (lesson.classroom && lesson.classroom.trim()) lines.push(`🚪 Кабинет: ${lesson.classroom}`);
  }
  return lines.join('\n');
}

function formatDay(dayLessons, dayName, group, dateStr) {
  if (!dayLessons || dayLessons.length === 0) {
    return `📅 **${dayName}**\nЗанятий нет`;
  }
  const formatted = dayLessons
    .map((lesson, i) => formatLesson(lesson, i, group, dateStr))
    .join('\n\n');
  return `📅 **${dayName}**\n\n${formatted}`;
}

// ─── Главное меню ─────────────────────────────────────────────────────────────

function mainMenuKeyboard() {
  return Keyboard.inlineKeyboard([
    [Keyboard.button.callback('📅 Расписание занятий', 'menu_schedule')],
    [Keyboard.button.callback('⚠️ Изменения в расписании', 'menu_changes')],
    [Keyboard.button.callback('📣 Мероприятия и новости', 'menu_events')],
    [Keyboard.button.callback('📝 Опросы и анкетирование', 'menu_surveys')],
  ]);
}

bot.command('start', async (ctx) => {
  const userId = ctx.user?.user_id;
  const name = ctx.user?.name || 'студент';
  const newUser = isNewUser(userId);

  registerUser(userId);

  if (newUser) {
    await ctx.reply(
      `👋 Привет, ${name}! Рад видеть тебя здесь!\n\n` +
      `Я — бот Физико-технического института ПетрГУ 🎓\n\n` +
      `Вот что я умею:\n\n` +
      `📅 *Расписание занятий*\n` +
      `Покажу расписание твоей группы на сегодня, завтра или всю неделю. Запомню твою группу — не нужно выбирать каждый раз.\n\n` +
      `⚠️ *Изменения в расписании*\n` +
      `Сообщу об отменённых парах — они будут отмечены прямо в расписании значком ❌.\n\n` +
      `📣 *Мероприятия и новости*\n` +
      `Свежие новости ПетрГУ и Физико-технического института в одном месте.\n\n` +
      `📝 *Опросы и анкетирование*\n` +
      `Здесь появляются объявления и ссылки на опросы от преподавателей и администрации.\n\n` +
      `━━━━━━━━━━━━━━━\n` +
      `Выбери нужный раздел 👇`,
      { format: 'markdown', attachments: [mainMenuKeyboard()] }
    );
  } else {
    await ctx.reply(
      `👋 С возвращением, ${name}!\n\nВыбери нужный раздел:`,
      { attachments: [mainMenuKeyboard()] }
    );
  }
});

// ─── Модуль: Расписание ───────────────────────────────────────────────────────

bot.action('menu_schedule', async (ctx) => {
  const userId = ctx.user?.user_id;
  const savedGroup = getUserGroup(userId);

  // Если есть сохранённая группа — предлагаем её
  if (savedGroup) {
    await ctx.reply(
      `📅 **Расписание занятий**\n\nТвоя группа: **${savedGroup}**\nПоказать расписание для неё?`,
      {
        format: 'markdown',
        attachments: [Keyboard.inlineKeyboard([
          [Keyboard.button.callback(`✅ Да, группа ${savedGroup}`, `group_${savedGroup}`)],
          [Keyboard.button.callback('🔄 Выбрать другую группу', 'schedule_pick_course')],
          [Keyboard.button.callback('◀️ Назад', 'back_main')],
        ])],
      }
    );
  } else {
    await ctx.reply('📅 **Расписание занятий**\n\nВыбери курс:', {
      format: 'markdown',
      attachments: [Keyboard.inlineKeyboard([
        [
          Keyboard.button.callback('1 курс', 'course_1'),
          Keyboard.button.callback('2 курс', 'course_2'),
          Keyboard.button.callback('3 курс', 'course_3'),
        ],
        [
          Keyboard.button.callback('4 курс', 'course_4'),
          Keyboard.button.callback('5 курс', 'course_5'),
        ],
        [Keyboard.button.callback('◀️ Назад', 'back_main')],
      ])],
    });
  }
});

// Выбор курса (когда пользователь хочет сменить группу)
bot.action('schedule_pick_course', async (ctx) => {
  await ctx.reply('Выбери курс:', {
    attachments: [Keyboard.inlineKeyboard([
      [
        Keyboard.button.callback('1 курс', 'course_1'),
        Keyboard.button.callback('2 курс', 'course_2'),
        Keyboard.button.callback('3 курс', 'course_3'),
      ],
      [
        Keyboard.button.callback('4 курс', 'course_4'),
        Keyboard.button.callback('5 курс', 'course_5'),
      ],
      [Keyboard.button.callback('◀️ Назад', 'menu_schedule')],
    ])],
  });
});

for (let course = 1; course <= 5; course++) {
  bot.action(`course_${course}`, async (ctx) => {
    try {
      const groups = await getFTIGroups();
      const courseGroups = groups[course];
      if (!courseGroups || courseGroups.length === 0) {
        await ctx.reply('Группы не найдены. Попробуй позже.', {
          attachments: [Keyboard.inlineKeyboard([[Keyboard.button.callback('◀️ Назад', 'menu_schedule')]])],
        });
        return;
      }
      const rows = [];
      for (let i = 0; i < courseGroups.length; i += 3) {
        rows.push(courseGroups.slice(i, i + 3).map(g =>
          Keyboard.button.callback(g.number, `group_${g.number}`)
        ));
      }
      rows.push([Keyboard.button.callback('◀️ Назад', 'menu_schedule')]);
      await ctx.reply(`📅 **${course} курс — выбери группу:**`, {
        format: 'markdown',
        attachments: [Keyboard.inlineKeyboard(rows)],
      });
    } catch {
      await ctx.reply('Ошибка при загрузке групп. Попробуй позже.');
    }
  });
}

bot.action(/^group_(\d+)$/, async (ctx) => {
  const groupNumber = ctx.match[1];
  const userId = ctx.user?.user_id;

  // Сохраняем группу пользователя
  setUserGroup(userId, groupNumber);

  const keyboard = Keyboard.inlineKeyboard([
    [
      Keyboard.button.callback('📆 Сегодня', `day_today_${groupNumber}`),
      Keyboard.button.callback('📆 Завтра', `day_tomorrow_${groupNumber}`),
    ],
    [Keyboard.button.callback('📋 Вся неделя', `day_week_${groupNumber}`)],
    [Keyboard.button.callback('◀️ Назад', `course_${groupNumber[2]}`)],
  ]);
  await ctx.reply(`Группа **${groupNumber}** — выбери период:`, {
    format: 'markdown',
    attachments: [keyboard],
  });
});

bot.action(/^day_today_(\d+)$/, async (ctx) => {
  const groupNumber = ctx.match[1];
  const todayIndex = getTodayIndex();
  if (todayIndex === -1) {
    await ctx.reply('Сегодня воскресенье — занятий нет! 🎉', {
      attachments: [Keyboard.inlineKeyboard([[Keyboard.button.callback('◀️ В меню', 'back_main')]])],
    });
    return;
  }
  try {
    const [schedule, week] = await Promise.all([
      fetchJson(`${API_BASE}/schedule/${groupNumber}`),
      getCurrentWeek(),
    ]);
    const dateStr = getMoscowDateStr();
    const dayLessons = schedule[week]?.[todayIndex] || [];
    const text = formatDay(dayLessons, `${DAYS_RU[todayIndex]}, сегодня`, groupNumber, dateStr);
    await ctx.reply(text, {
      format: 'markdown',
      attachments: [Keyboard.inlineKeyboard([
        [Keyboard.button.callback('📆 Завтра', `day_tomorrow_${groupNumber}`)],
        [Keyboard.button.callback('📋 Вся неделя', `day_week_${groupNumber}`)],
        [Keyboard.button.callback('◀️ В меню', 'back_main')],
      ])],
    });
  } catch {
    await ctx.reply('Ошибка при загрузке расписания. Попробуй позже.');
  }
});

bot.action(/^day_tomorrow_(\d+)$/, async (ctx) => {
  const groupNumber = ctx.match[1];
  const tomorrowIndex = getTomorrowIndex();
  try {
    const [schedule, week] = await Promise.all([
      fetchJson(`${API_BASE}/schedule/${groupNumber}`),
      getCurrentWeek(),
    ]);
    const currentDay = new Date().getDay();
    let targetWeek = week;
    if (currentDay === 6) targetWeek = week === 'numerator' ? 'denominator' : 'numerator';
    const dateStr = getMoscowDateStr(1);
    const dayLessons = schedule[targetWeek]?.[tomorrowIndex] || [];
    const text = formatDay(dayLessons, `${DAYS_RU[tomorrowIndex]}, завтра`, groupNumber, dateStr);
    await ctx.reply(text, {
      format: 'markdown',
      attachments: [Keyboard.inlineKeyboard([
        [Keyboard.button.callback('📆 Сегодня', `day_today_${groupNumber}`)],
        [Keyboard.button.callback('📋 Вся неделя', `day_week_${groupNumber}`)],
        [Keyboard.button.callback('◀️ В меню', 'back_main')],
      ])],
    });
  } catch {
    await ctx.reply('Ошибка при загрузке расписания. Попробуй позже.');
  }
});

bot.action(/^day_week_(\d+)$/, async (ctx) => {
  const groupNumber = ctx.match[1];
  try {
    const [schedule, week] = await Promise.all([
      fetchJson(`${API_BASE}/schedule/${groupNumber}`),
      getCurrentWeek(),
    ]);
    const weekName = week === 'numerator' ? 'числитель' : 'знаменатель';
    const days = schedule[week] || [];
    const dateStr = getMoscowDateStr();
    let text = `📋 **Расписание группы ${groupNumber}**\n_(текущая неделя: ${weekName})_\n\n`;
    if (days.length === 0) {
      text += 'Расписание не найдено.';
    } else {
      text += days
        .map((dayLessons, i) => formatDay(dayLessons, DAYS_RU[i], groupNumber, dateStr))
        .join('\n\n─────────────────\n\n');
    }
    await ctx.reply(text, {
      format: 'markdown',
      attachments: [Keyboard.inlineKeyboard([
        [Keyboard.button.callback('📆 Сегодня', `day_today_${groupNumber}`)],
        [Keyboard.button.callback('◀️ В меню', 'back_main')],
      ])],
    });
  } catch {
    await ctx.reply('Ошибка при загрузке расписания. Попробуй позже.');
  }
});

// ─── Модуль: Изменения в расписании ──────────────────────────────────────────

function getCancelledForDate(dateStr) {
  return Object.keys(cancelledLessons)
    .filter(key => key.startsWith(dateStr))
    .map(key => {
      const parts = key.split('_');
      return { group: parts[1], lessonNum: parts[2] };
    });
}

bot.action('menu_changes', async (ctx) => {
  const isAdmin = ADMIN_IDS.includes(ctx.user?.user_id);
  const today = getMoscowDateStr();
  const cancelled = getCancelledForDate(today);
  const dateLabel = new Date(Date.now() + 3 * 60 * 60 * 1000)
    .toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });

  let text;
  if (cancelled.length === 0) {
    text = `⚠️ **Изменения в расписании**\n_${dateLabel}_\n\nНа сегодня изменений нет.`;
  } else {
    const byGroup = {};
    for (const { group, lessonNum } of cancelled) {
      if (!byGroup[group]) byGroup[group] = [];
      byGroup[group].push(lessonNum);
    }
    text = `⚠️ **Изменения в расписании**\n_${dateLabel}_\n\n`;
    for (const [group, lessons] of Object.entries(byGroup)) {
      const lessonList = lessons.sort().map(n => `Пара №${n}`).join(', ');
      text += `❌ Группа **${group}**: ${lessonList} — отменена\n`;
    }
  }

  const rows = [];
  if (isAdmin) rows.push([Keyboard.button.callback('➕ Отметить отмену пары', 'admin_cancel_start')]);
  if (isAdmin && cancelled.length > 0) rows.push([Keyboard.button.callback('🗑 Снять отмену', 'admin_cancel_remove')]);
  rows.push([Keyboard.button.callback('◀️ В меню', 'back_main')]);

  await ctx.reply(text, {
    format: 'markdown',
    attachments: [Keyboard.inlineKeyboard(rows)],
  });
});

// Шаг 1: выбор даты — календарь на 30 дней
bot.action('admin_cancel_start', async (ctx) => {
  if (!ADMIN_IDS.includes(ctx.user?.user_id)) return;

  const rows = [];
  let row = [];
  for (let i = 0; i < 30; i++) {
    const date = new Date(Date.now() + 3 * 60 * 60 * 1000 + i * 86400000);
    const dateStr = date.toISOString().slice(0, 10);
    const label = date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
    row.push(Keyboard.button.callback(label, `acd_${dateStr}`));
    if (row.length === 4) { rows.push(row); row = []; }
  }
  if (row.length > 0) rows.push(row);
  rows.push([Keyboard.button.callback('◀️ Отмена', 'menu_changes')]);

  await ctx.reply('📅 Выбери дату отмены:', {
    attachments: [Keyboard.inlineKeyboard(rows)],
  });
});

// Шаг 2: выбор курса
bot.action(/^acd_(\d{4}-\d{2}-\d{2})$/, async (ctx) => {
  if (!ADMIN_IDS.includes(ctx.user?.user_id)) return;
  const dateStr = ctx.match[1];
  adminCancelState[ctx.user.user_id] = { date: dateStr };

  await ctx.reply('Выбери курс:', {
    attachments: [Keyboard.inlineKeyboard([
      [
        Keyboard.button.callback('1 курс', 'acc_1'),
        Keyboard.button.callback('2 курс', 'acc_2'),
        Keyboard.button.callback('3 курс', 'acc_3'),
      ],
      [
        Keyboard.button.callback('4 курс', 'acc_4'),
        Keyboard.button.callback('5 курс', 'acc_5'),
      ],
      [Keyboard.button.callback('◀️ Отмена', 'menu_changes')],
    ])],
  });
});

// Шаг 3: выбор группы
for (let course = 1; course <= 5; course++) {
  bot.action(`acc_${course}`, async (ctx) => {
    if (!ADMIN_IDS.includes(ctx.user?.user_id)) return;
    const state = adminCancelState[ctx.user.user_id];
    if (!state) return;
    try {
      const groups = await getFTIGroups();
      const courseGroups = groups[course];
      const rows = [];
      for (let i = 0; i < courseGroups.length; i += 3) {
        rows.push(courseGroups.slice(i, i + 3).map(g =>
          Keyboard.button.callback(g.number, `acg_${g.number}`)
        ));
      }
      rows.push([Keyboard.button.callback('◀️ Отмена', 'menu_changes')]);
      await ctx.reply('Выбери группу:', { attachments: [Keyboard.inlineKeyboard(rows)] });
    } catch {
      await ctx.reply('Ошибка загрузки групп.');
    }
  });
}

// Шаг 4: загружаем реальное расписание на выбранную дату и показываем пары
bot.action(/^acg_(\d+)$/, async (ctx) => {
  if (!ADMIN_IDS.includes(ctx.user?.user_id)) return;
  const group = ctx.match[1];
  const state = adminCancelState[ctx.user.user_id];
  if (!state) return;
  adminCancelState[ctx.user.user_id] = { ...state, group };

  try {
    const dayIndex = getDayIndexFromDate(state.date);

    if (dayIndex === -1) {
      await ctx.reply('Выбранная дата — воскресенье, занятий нет.', {
        attachments: [Keyboard.inlineKeyboard([[Keyboard.button.callback('◀️ Отмена', 'menu_changes')]])],
      });
      return;
    }

    const [schedule, week] = await Promise.all([
      fetchJson(`${API_BASE}/schedule/${group}`),
      getCurrentWeek(),
    ]);

    const dayLessons = schedule[week]?.[dayIndex] || [];

    if (dayLessons.length === 0) {
      await ctx.reply(`В расписании группы **${group}** на эту дату занятий нет.`, {
        format: 'markdown',
        attachments: [Keyboard.inlineKeyboard([[Keyboard.button.callback('◀️ Отмена', 'menu_changes')]])],
      });
      return;
    }

    const dateLabel = new Date(state.date + 'T12:00:00Z')
      .toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });

    // Показываем каждую пару как кнопку с названием и временем
    const rows = dayLessons.map((lesson, i) => {
      const lessonNum = i + 1;
      const alreadyCancelled = cancelledLessons[cancelKey(state.date, group, String(lessonNum))];
      const label = alreadyCancelled
        ? `❌ ${lesson.start_time} ${lesson.title.slice(0, 25)}`
        : `${lesson.start_time}–${lesson.end_time} | ${lesson.title.slice(0, 25)}`;
      return [Keyboard.button.callback(label, `acl_${lessonNum}`)];
    });
    rows.push([Keyboard.button.callback('◀️ Отмена', 'menu_changes')]);

    await ctx.reply(
      `📅 Группа **${group}**, **${dateLabel}**\n\nВыбери пару для отмены:`,
      {
        format: 'markdown',
        attachments: [Keyboard.inlineKeyboard(rows)],
      }
    );
  } catch {
    await ctx.reply('Ошибка загрузки расписания. Попробуй позже.');
  }
});

// Шаг 5: сохранение отмены
bot.action(/^acl_(\d+)$/, async (ctx) => {
  if (!ADMIN_IDS.includes(ctx.user?.user_id)) return;
  const lessonNum = ctx.match[1];
  const state = adminCancelState[ctx.user.user_id];
  if (!state || !state.group) return;

  cancelledLessons[cancelKey(state.date, state.group, lessonNum)] = true;
  delete adminCancelState[ctx.user.user_id];

  const dateLabel = new Date(state.date + 'T12:00:00Z')
    .toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });

  await ctx.reply(
    `✅ Готово!\n\nПара №${lessonNum} группы **${state.group}** на **${dateLabel}** отмечена как отменённая.\n\nСтуденты увидят ❌ при просмотре расписания.`,
    {
      format: 'markdown',
      attachments: [Keyboard.inlineKeyboard([
        [Keyboard.button.callback('➕ Добавить ещё', 'admin_cancel_start')],
        [Keyboard.button.callback('◀️ К изменениям', 'menu_changes')],
      ])],
    }
  );
});

// Снять отмену
bot.action('admin_cancel_remove', async (ctx) => {
  if (!ADMIN_IDS.includes(ctx.user?.user_id)) return;
  const today = getMoscowDateStr();
  const cancelled = getCancelledForDate(today);

  if (cancelled.length === 0) {
    await ctx.reply('Нет активных отмен на сегодня.', {
      attachments: [Keyboard.inlineKeyboard([[Keyboard.button.callback('◀️ Назад', 'menu_changes')]])],
    });
    return;
  }

  const rows = cancelled.map(({ group, lessonNum }) => [
    Keyboard.button.callback(
      `✅ Вернуть: группа ${group}, пара №${lessonNum}`,
      `acr_${today}_${group}_${lessonNum}`
    ),
  ]);
  rows.push([Keyboard.button.callback('◀️ Назад', 'menu_changes')]);

  await ctx.reply('Выбери отмену для снятия:', {
    attachments: [Keyboard.inlineKeyboard(rows)],
  });
});

bot.action(/^acr_(.+)$/, async (ctx) => {
  if (!ADMIN_IDS.includes(ctx.user?.user_id)) return;
  delete cancelledLessons[ctx.match[1]];
  await ctx.reply('✅ Отмена снята. Пара восстановлена в расписании.', {
    attachments: [Keyboard.inlineKeyboard([[Keyboard.button.callback('◀️ К изменениям', 'menu_changes')]])],
  });
});

// ─── Модуль: Мероприятия и новости ───────────────────────────────────────────

async function fetchNews(query) {
  const encoded = encodeURIComponent(query);
  const url = `https://news.google.com/rss/search?q=${encoded}&hl=ru&gl=RU&ceid=RU:ru`;
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      'Accept': 'application/rss+xml, application/xml, text/xml, */*',
    },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const xml = await res.text();

  const items = [];
  const itemRegex = /<item>([\s\S]*?)<\/item>/g;
  let match;
  while ((match = itemRegex.exec(xml)) !== null) {
    const block = match[1];
    const title = (block.match(/<title><!\[CDATA\[(.*?)\]\]><\/title>/) ||
                   block.match(/<title>(.*?)<\/title>/))?.[1]?.trim() || '';
    const link  = (block.match(/<link>(.*?)<\/link>/) ||
                   block.match(/<guid>(.*?)<\/guid>/))?.[1]?.trim() || '';
    const pubDate = block.match(/<pubDate>(.*?)<\/pubDate>/)?.[1]?.trim() || '';
    const source = block.match(/<source[^>]*>(.*?)<\/source>/)?.[1]?.trim() || '';
    if (title) items.push({ title, link, pubDate, source });
  }
  return items;
}

function isToday(pubDateStr) {
  if (!pubDateStr) return false;
  const toMoscow = (d) => new Date(d.getTime() + 3 * 60 * 60 * 1000);
  const newsDate = toMoscow(new Date(pubDateStr));
  const today    = toMoscow(new Date());
  return (
    newsDate.getUTCFullYear() === today.getUTCFullYear() &&
    newsDate.getUTCMonth()    === today.getUTCMonth()    &&
    newsDate.getUTCDate()     === today.getUTCDate()
  );
}

function formatNewsItem(item, index) {
  let text = `${index}. **${item.title}**`;
  if (item.source) text += `\n📰 ${item.source}`;
  if (item.link)   text += `\n🔗 Читать: ${item.link}`;
  return text;
}

async function sendNews(ctx, query, title, backAction) {
  await ctx.reply('⏳ Загружаю новости...', { format: 'markdown' });
  try {
    const items = await fetchNews(query);
    if (!items.length) {
      await ctx.reply('Не удалось загрузить новости. Попробуй позже.', {
        attachments: [Keyboard.inlineKeyboard([[Keyboard.button.callback('◀️ Назад', backAction)]])],
      });
      return;
    }
    const todayItems = items.filter(item => isToday(item.pubDate));
    let text;
    if (todayItems.length > 0) {
      const dateStr = new Date().toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
      text = `${title} — **${dateStr}**\n\n`;
      text += todayItems.map((item, i) => formatNewsItem(item, i + 1)).join('\n\n');
    } else {
      const dateStr = items[0].pubDate
        ? new Date(items[0].pubDate).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' })
        : '';
      text = `${title}\n_Новостей за сегодня нет. Последние новости${dateStr ? ` (от ${dateStr})` : ''}:_\n\n`;
      text += items.slice(0, 5).map((item, i) => formatNewsItem(item, i + 1)).join('\n\n');
    }
    await ctx.reply(text, {
      format: 'markdown',
      attachments: [Keyboard.inlineKeyboard([
        [Keyboard.button.callback('🔄 Обновить', backAction === 'menu_events' ? 'news_petrsu' : 'news_fti')],
        [Keyboard.button.callback('◀️ Назад', 'menu_events')],
      ])],
    });
  } catch {
    await ctx.reply('Ошибка при загрузке новостей. Попробуй позже.', {
      attachments: [Keyboard.inlineKeyboard([[Keyboard.button.callback('◀️ Назад', 'menu_events')]])],
    });
  }
}

bot.action('menu_events', async (ctx) => {
  await ctx.reply('📣 **Мероприятия и новости**\n\nВыбери источник:', {
    format: 'markdown',
    attachments: [Keyboard.inlineKeyboard([
      [Keyboard.button.callback('🏛 Новости ПетрГУ', 'news_petrsu')],
      [Keyboard.button.callback('🔬 Новости ФТИ', 'news_fti')],
      [Keyboard.button.callback('◀️ В меню', 'back_main')],
    ])],
  });
});

bot.action('news_petrsu', async (ctx) => {
  await sendNews(
    ctx,
    'Петрозаводский государственный университет ПетрГУ',
    '🏛 **Новости ПетрГУ**',
    'menu_events'
  );
});

bot.action('news_fti', async (ctx) => {
  await sendNews(
    ctx,
    'Физико-технический институт ПетрГУ Петрозаводск',
    '🔬 **Новости ФТИ**',
    'menu_events'
  );
});

// ─── Модуль: Опросы и анкетирование ──────────────────────────────────────────

bot.action('menu_surveys', async (ctx) => {
  const isAdmin = ADMIN_IDS.includes(ctx.user?.user_id);

  let text;
  if (surveysStorage.length === 0) {
    text = '📝 **Опросы и анкетирование**\n\nОбъявлений пока нет.';
  } else {
    text = '📝 **Опросы и анкетирование**\n\n';
    text += surveysStorage
      .slice().reverse()
      .map(s => {
        const date = new Date(s.createdAt).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
        return `📌 _${date}_\n${s.text}`;
      })
      .join('\n\n─────────────\n\n');
  }

  const rows = [];
  if (isAdmin) rows.push([Keyboard.button.callback('➕ Добавить объявление', 'admin_survey_add')]);
  if (isAdmin && surveysStorage.length > 0) rows.push([Keyboard.button.callback('🗑 Удалить объявление', 'admin_survey_delete')]);
  rows.push([Keyboard.button.callback('◀️ В меню', 'back_main')]);

  await ctx.reply(text, {
    format: 'markdown',
    attachments: [Keyboard.inlineKeyboard(rows)],
  });
});

bot.action('admin_survey_add', async (ctx) => {
  if (!ADMIN_IDS.includes(ctx.user?.user_id)) return;
  awaitingSurveyInput.add(ctx.user.user_id);
  await ctx.reply(
    '✏️ Напиши текст объявления. Можно добавить ссылку прямо в текст.\n\nНапример:\n_Пройдите опрос: https://forms.google.com/..._\n\nДля отмены напиши /cancel',
    { format: 'markdown' }
  );
});

bot.action('admin_survey_delete', async (ctx) => {
  if (!ADMIN_IDS.includes(ctx.user?.user_id)) return;
  if (surveysStorage.length === 0) {
    await ctx.reply('Нет объявлений для удаления.', {
      attachments: [Keyboard.inlineKeyboard([[Keyboard.button.callback('◀️ Назад', 'menu_surveys')]])],
    });
    return;
  }
  const rows = surveysStorage.slice().reverse().map(s => {
    const preview = s.text.slice(0, 40) + (s.text.length > 40 ? '...' : '');
    return [Keyboard.button.callback(`🗑 ${preview}`, `asd_${s.id}`)];
  });
  rows.push([Keyboard.button.callback('◀️ Назад', 'menu_surveys')]);
  await ctx.reply('Выбери объявление для удаления:', {
    attachments: [Keyboard.inlineKeyboard(rows)],
  });
});

bot.action(/^asd_(\d+)$/, async (ctx) => {
  if (!ADMIN_IDS.includes(ctx.user?.user_id)) return;
  const id = parseInt(ctx.match[1]);
  const idx = surveysStorage.findIndex(s => s.id === id);
  if (idx !== -1) surveysStorage.splice(idx, 1);
  await ctx.reply('✅ Объявление удалено.', {
    attachments: [Keyboard.inlineKeyboard([[Keyboard.button.callback('◀️ Назад', 'menu_surveys')]])],
  });
});

// ─── Кнопка "Назад в главное меню" ───────────────────────────────────────────

bot.action('back_main', (ctx) => {
  ctx.reply('Главное меню:', { attachments: [mainMenuKeyboard()] });
});

// ─── Обработка текстовых сообщений ───────────────────────────────────────────

bot.on('message_created', async (ctx) => {
  const userId = ctx.user?.user_id;
  const text = ctx.message?.body?.text || '';

  if (text === '/cancel') {
    delete adminCancelState[userId];
    awaitingSurveyInput.delete(userId);
    await ctx.reply('Отменено.', {
      attachments: [Keyboard.inlineKeyboard([[Keyboard.button.callback('◀️ В меню', 'back_main')]])],
    });
    return;
  }

  if (awaitingSurveyInput.has(userId)) {
    awaitingSurveyInput.delete(userId);
    surveysStorage.push({
      id: surveyIdCounter++,
      text,
      createdAt: Date.now(),
      authorId: userId,
    });
    await ctx.reply('✅ Объявление опубликовано! Все пользователи увидят его в разделе «Опросы и анкетирование».', {
      attachments: [Keyboard.inlineKeyboard([[Keyboard.button.callback('◀️ В меню', 'back_main')]])],
    });
    return;
  }

  await ctx.reply('Выбери раздел:', { attachments: [mainMenuKeyboard()] });
});

// ─── Запуск ───────────────────────────────────────────────────────────────────

console.log('Бот ФТИ ПетрГУ запускается...');
bot.start();
