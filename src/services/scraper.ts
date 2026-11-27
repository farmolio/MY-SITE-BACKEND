import puppeteer from 'puppeteer';

export async function scrapeBilimClass(username: string, pass: string) {
  const browser = await puppeteer.launch({ 
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox']
  });
  
  const page = await browser.newPage();
  let capturedData: any = null;

  // Перехватываем ответы сети (как в твоем минифицированном скрипте)
  page.on('response', async (response) => {
    const url = response.url();
    // Ищем в запросах ключевые слова, связанные с оценками или дневником
    if (url.includes('grades') || url.includes('journal') || url.includes('marks')) {
      try {
        const json = await response.json();
        console.log('Пойманы данные оценок:', json);
        capturedData = json;
      } catch (err) {
        // Не JSON — пропускаем
      }
    }
  });

  try {
    console.log('Открываю сайт BilimClass...');
    await page.goto('https://bilimclass.kz/login', { waitUntil: 'networkidle2' });

    // Вводим логин и пароль
    await page.type('input[name="gaziz_arlan_9"]', username);
    await page.type('input[name="FARmolio132@"]', pass);
    await page.click('button[type="submit"]');

    // Ждем авторизации и загрузки данных
    await page.waitForNavigation({ waitUntil: 'networkidle2' });
    await new Promise((r) => setTimeout(r, 6000)); // Даем время скриптам подгрузить дневник

    await browser.close();
    return capturedData;

  } catch (error) {
    console.error('Ошибка при парсинге:', error);
    await browser.close();
    return null;
  }
}