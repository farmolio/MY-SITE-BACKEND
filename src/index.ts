import type { Core } from "@strapi/strapi";

function escapeIcsText(value: unknown): string {
  return String(value ?? "")
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

function formatIcsLocalDateTime(
  year: number,
  month: number,
  day: number,
  hours = 12,
  minutes = 0,
): string {
  const yyyy = String(year).padStart(4, "0");
  const mm = String(month).padStart(2, "0");
  const dd = String(day).padStart(2, "0");
  const hh = String(hours).padStart(2, "0");
  const min = String(minutes).padStart(2, "0");
  return `${yyyy}${mm}${dd}T${hh}${min}00`;
}

function parseTimeParts(rawTime?: unknown): { hours: number; minutes: number } {
  if (typeof rawTime !== "string") return { hours: 12, minutes: 0 };
  const match = rawTime.trim().match(/^(\d{1,2}):(\d{2})/);
  if (!match) return { hours: 12, minutes: 0 };
  const hours = Math.min(23, Math.max(0, Number(match[1])));
  const minutes = Math.min(59, Math.max(0, Number(match[2])));
  return { hours, minutes };
}

function parseDateParts(rawDate?: unknown): {
  year: number;
  month: number;
  day: number;
} | null {
  if (typeof rawDate !== "string") return null;
  const trimmed = rawDate.trim();

  const isoMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (isoMatch) {
    return {
      year: Number(isoMatch[1]),
      month: Number(isoMatch[2]),
      day: Number(isoMatch[3]),
    };
  }

  const ruMatch = trimmed.match(/^(\d{1,2})\.(\d{1,2})\.(\d{2,4})$/);
  if (ruMatch) {
    const rawYear = Number(ruMatch[3]);
    return {
      year: rawYear < 100 ? 2000 + rawYear : rawYear,
      month: Number(ruMatch[2]),
      day: Number(ruMatch[1]),
    };
  }

  return null;
}

export default {
  register({ strapi }: { strapi: Core.Strapi }) {
    strapi.server.routes([
      {
        method: "GET",
        path: "/api/calendar.ics",
        handler: async (ctx) => {
          const expectedSecret =
            process.env.CALENDAR_ICS_SECRET || "moi-sekret-12345";
          const providedSecret = String(ctx.query?.secret || "");

          if (!providedSecret || providedSecret !== expectedSecret) {
            ctx.status = 401;
            ctx.body = "Unauthorized";
            return;
          }

          const now = new Date();
          const dtStamp = formatIcsLocalDateTime(
            now.getUTCFullYear(),
            now.getUTCMonth() + 1,
            now.getUTCDate(),
            now.getUTCHours(),
            now.getUTCMinutes(),
          );

          const lines: string[] = [
            "BEGIN:VCALENDAR",
            "VERSION:2.0",
            "PRODID:-//PersonalHub//CalendarBridge//RU",
            "CALSCALE:GREGORIAN",
            "METHOD:PUBLISH",
            "X-WR-CALNAME:Мой сайт",
          ];

          const addVEvent = (params: {
            uid: string;
            summary: string;
            description?: string;
            startDate: Date;
            durationMinutes?: number;
            alarmType: "homework" | "event";
          }) => {
            const start = params.startDate;
            const end = new Date(
              start.getTime() + (params.durationMinutes ?? 60) * 60 * 1000,
            );

            const dtStart = formatIcsLocalDateTime(
              start.getFullYear(),
              start.getMonth() + 1,
              start.getDate(),
              start.getHours(),
              start.getMinutes(),
            );
            const dtEnd = formatIcsLocalDateTime(
              end.getFullYear(),
              end.getMonth() + 1,
              end.getDate(),
              end.getHours(),
              end.getMinutes(),
            );

            // Для домашки — напоминание накануне в 20:00 (за 16 часов до 12:00 дня сдачи)
            // Для обычного события/задачи — за 1 час до начала (-PT1H)
            const trigger =
              params.alarmType === "homework" ? "-PT16H" : "-PT1H";

            lines.push(
              "BEGIN:VEVENT",
              `UID:${escapeIcsText(params.uid)}`,
              `DTSTAMP:${dtStamp}Z`,
              `DTSTART:${dtStart}`,
              `DTEND:${dtEnd}`,
              `SUMMARY:${escapeIcsText(params.summary)}`,
            );

            if (params.description) {
              lines.push(`DESCRIPTION:${escapeIcsText(params.description)}`);
            }

            lines.push(
              "BEGIN:VALARM",
              "ACTION:DISPLAY",
              `DESCRIPTION:${escapeIcsText(params.summary)}`,
              `TRIGGER:${trigger}`,
              "END:VALARM",
              "END:VEVENT",
            );
          };

          // 1. События из CalendarEvent
          try {
            const calRows: any[] = await strapi
              .documents("api::calendar-event.calendar-event" as any)
              .findMany({ limit: 200 });

            for (const row of calRows || []) {
              const dateParts = parseDateParts(row.date);
              if (!dateParts) continue;
              const { hours, minutes } = parseTimeParts(row.time);
              const startDate = new Date(
                dateParts.year,
                dateParts.month - 1,
                dateParts.day,
                hours,
                minutes,
                0,
              );
              addVEvent({
                uid: `cal-${row.documentId || row.id}@personal-hub`,
                summary: row.title || "Событие",
                description: row.location
                  ? `Категория: ${row.category || "Личное"} | Локация: ${row.location}`
                  : `Категория: ${row.category || "Личное"}`,
                startDate,
                alarmType: "event",
              });
            }
          } catch {}

          // 2. Задачи из Task (название -> category, описание -> Title)
          try {
            const taskRows: any[] = await strapi
              .documents("api::task.task" as any)
              .findMany({ limit: 200 });

            for (const row of taskRows || []) {
              const y = Number(row.year || now.getFullYear());
              const m = Number(row.month || now.getMonth() + 1);
              const d = Number(row.day || now.getDate());
              const { hours, minutes } = parseTimeParts(row.time);
              const startDate = new Date(y, m - 1, d, hours, minutes, 0);

              const name = row.category || row.Title || "Задача";
              const desc = row.category ? row.Title || "" : "";

              addVEvent({
                uid: `task-${row.documentId || row.id}@personal-hub`,
                summary: name,
                description: desc || undefined,
                startDate,
                alarmType: "event",
              });
            }
          } catch {}

          // 3. Домашка из School homework (school-grade / school-homework)
          const hwUids = [
            "api::school-grade.school-grade",
            "api::school-homework.school-homework",
          ];
          for (const uid of hwUids) {
            try {
              const hwRows: any[] = await strapi
                .documents(uid as any)
                .findMany({ limit: 200 });

              for (const row of hwRows || []) {
                if (row.completed) continue;

                const y = Number(row.year || now.getFullYear());
                const m = Number(row.month || now.getMonth() + 1);
                const d = Number(row.day || now.getDate());
                const startDate = new Date(y, m - 1, d, 12, 0, 0);
                const subject = row.subject || "Предмет";
                const taskText = row.Task || row.task || "Задание";

                addVEvent({
                  uid: `hw-${row.documentId || row.id}@personal-hub`,
                  summary: `ДЗ`,
                  description: `(${subject}): ${taskText}:
                   Домашнее задание по предмету ${subject}`,
                  startDate,
                  alarmType: "homework",
                });
              }

              for (const row of hwRows || []) {
                const y = Number(row.year || now.getFullYear());
                const m = Number(row.month || now.getMonth() + 1);
                const d = Number(row.day || now.getDate());
                const startDate = new Date(y, m - 1, d, 12, 0, 0);
                const subject = row.subject || "Предмет";
                const taskText = row.Task || row.task || "Задание";

                addVEvent({
                  uid: `hw-${row.documentId || row.id}@personal-hub`,
                  summary: `ДЗ (${subject}): ${taskText}`,
                  description: `Домашнее задание по предмету ${subject}`,
                  startDate,
                  alarmType: "homework",
                });
              }
              break;
            } catch {}
          }

          lines.push("END:VCALENDAR");

          ctx.type = "text/calendar; charset=utf-8";
          ctx.set("Content-Disposition", 'inline; filename="calendar.ics"');
          ctx.body = lines.join("\r\n");
        },
        config: {
          auth: false,
        },
      },
    ]);
  },

  bootstrap(/* { strapi }: { strapi: Core.Strapi } */) {},
};
