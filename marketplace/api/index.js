// Ponto de entrada do Vercel: exporta a app Express como funcao serverless.
// As rotas /api/* e /webhook/* sao direcionadas para ca pelo vercel.json.
import app from '../server/app.js';

export default app;
