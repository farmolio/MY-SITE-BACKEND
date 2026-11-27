import { scrapeBilimClass } from '../../../services/scraper';

export default {
  async triggerSync(ctx: any) {
    try {
      // Здесь ты можешь передать свои реальные логин и пароль от BilimClass 
      // (лучше потом вынести их в файл .env)
      const username = "gaziz_arlan_9"; // твой_логин";
      const password = "FARmolio132@"; // твой_пароль ";

      // Запускаем парсер
      const data = await scrapeBilimClass(username, password);

      if (!data) {
        return ctx.badRequest({ message: "Не удалось получить данные с BilimClass" });
      }

      // Здесь можно пройтись по полученным данным и сохранить их в базу Strapi через strapi.documents(...)
      // Пример сохранения:
      // await strapi.documents('api::school-grade.school-grade').create({
      //   data: { subject: data.subject, grade: data.grade, ... }
      // });

      ctx.body = { success: true, message: "Синхронизация прошла успешно!", data };
    } catch (err) {
      ctx.internalServerError({ error: err });
    }
  }
};