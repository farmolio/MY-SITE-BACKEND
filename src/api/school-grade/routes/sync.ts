export default {
  routes: [
    {
      method: 'GET',
      path: '/school-grades/sync',
      handler: 'sync.triggerSync',
      config: {
        auth: false, // Пока делаем доступным без токена для теста
      },
    },
  ],
};