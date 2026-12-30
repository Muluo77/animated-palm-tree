import { createApp } from './app.mjs';

const port = Number(process.env.PORT) || 4175;
const host = process.env.HOST || '127.0.0.1';

const app = createApp();
app.listen(port, host, () => {
  console.log(`推敲 running at http://${host}:${port}`);
  if (!process.env.LLM_API_KEY) {
    console.log('未配置 LLM_API_KEY：页面默认只启用本地写作体检，也可以在页面设置中填入 API Key。');
  }
});
