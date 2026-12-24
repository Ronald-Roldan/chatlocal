import express from 'express';

const app = express();
const port = Number(process.env.PORT ?? 3000);

app.get('/', (req, res) => {
  res.send('Hello World!');
});

// HOST: 127.0.0.1 on this machine; 0.0.0.0 inside a container.
app.listen(port, process.env.HOST ?? '127.0.0.1', () => {
  console.log(`Example app listening on port ${port}`);
});
