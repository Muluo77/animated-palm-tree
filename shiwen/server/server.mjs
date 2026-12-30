import { createApp } from './app.mjs';

const port = Number(process.env.PORT) || 4174;
const host = process.env.HOST || '127.0.0.1';

const app = createApp();
app.listen(port, host, () => {
  console.log(`拾问 running at http://${host}:${port}`);
  if (!process.env.LLM_API_KEY) {
    console.log('未配置 LLM_API_KEY：页面默认以本地检索模式工作，也可以在页面设置中填入 API Key。');
  }
});
