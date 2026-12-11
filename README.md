# Zancada Loca 🏃💥

Juego de atletismo con física *ragdoll* para el navegador, hecho con **Three.js**.
Controlas **cada pierna con una tecla**: no gana quien machaca más rápido, sino quien lleva el mejor **ritmo**.
Si te equivocas, tropiezas, acabas corriendo de rodillas o rodando por la pista.

Funciona **sin internet**: todo (gráficos, sonido sintetizado y servidor de red) va incluido.

## Pruebas

| Velocidad | Saltos | Vallas | Extra |
|---|---|---|---|
| 10 m, 30 m, 60 m, 100 m | Salto largo, triple salto | 60 m vallas, 110 m vallas | 100 m obstáculos con ría |

Preajuste **Octatlón**: las 8 pruebas seguidas, con puntos por marca.

## Modos

- **Solitario**: contra rivales controlados por la máquina (Fácil, Medio, Difícil, Experto).
- **Multijugador local**: hasta **4 jugadores en un mismo teclado** (o con mandos), con pantalla dividida en las carreras.
- **Multijugador online con salas**: cada jugador en su equipo, a través del servidor incluido (Render o red local).
  - Lista de **salas públicas**: cualquiera puede entrar y jugar.
  - **Salas privadas con contraseña** para partidas entre amigos: el servidor solo guarda un hash
    (scrypt con sal), limita los intentos fallidos y la sala puede **ocultarse de la lista**
    (se entra con su código de 5 letras). En Render la conexión va cifrada (HTTPS / `wss://`).
  - Cada sala tiene su anfitrión, que elige las pruebas, los rivales IA y los intentos. Hasta 8 jugadores por sala.
- Carreras: todos a la vez, en un máximo de 8 calles (las libres se rellenan con IA si quieres).
  Saltos: **por turnos**, de 1 a 3 intentos.
- **Récords**: récord mundial y mejores marcas personales de cada prueba, guardados en el navegador.
  El récord mundial se puede batir en solitario y en multijugador. Al batirlo hay una celebración
  con cámara lenta, confeti, fuegos artificiales y flashes.
- **Repeticiones**: tras cada prueba puedes ver la repetición (con pausa, cámara lenta, avance y retroceso).
  Solo se **guardan** en el sistema (IndexedDB) cuando se bate un **récord mundial**.
- **Podio** con medallas al terminar las pruebas elegidas.

## Controles

| Jugador | Pierna izq. | Pierna der. | Inclinarse / saltar |
|---|---|---|---|
| 1 | ← | → | ↑ |
| 2 | A | D | W |
| 3 | J | L | I |
| 4 | Num 4 | Num 6 | Num 8 |

Las teclas se pueden cambiar en **Controles**. El mando N controla al jugador N (gatillos = piernas, A = inclinarse).

- Pulsa una pierna para levantarla y adelantarla; suéltala para apoyarla y empujar. Alterna con ritmo.
- **Inclinarse**: lanzarse en la meta, saltar vallas, batir en la tabla (y en el triple, volver a pulsar en cada apoyo).
- En el aire de un salto, mantener las piernas pulsadas las estira hacia delante para caer más lejos, pero cuidado con caer de culo.
- Si caes de rodillas, alterna las piernas varias veces para levantarte.

## Jugar

### En Render (recomendado para probarlo)

El repositorio incluye `render.yaml`:

1. En [Render](https://render.com) → **New → Blueprint** y elige este repositorio (o **New → Web Service** con
   *Build command* `npm ci && npm run build` y *Start command* `npm start`).
2. Abre la URL que te da Render y pásala a quien quieras: en **Multijugador online** verán las salas públicas
   o podrán entrar en la tuya con el código (y la contraseña, si es privada).

> En el plan gratuito el servicio se duerme tras un rato sin uso; la primera carga puede tardar unos segundos.

### En tu equipo / red local (sin internet)

```bash
npm install
npm run build
npm start
```

Abre `http://localhost:8080`. Para jugar en red, los demás equipos de la misma wifi abren la dirección
`http://IP-DEL-SERVIDOR:8080` que muestra la consola y entran en **Multijugador online**.

Para solitario y multijugador local también puedes abrir `index.html` directamente (ya incluye `dist/game.js` compilado).

## Desarrollo

- `src/physics/`: modelo físico plano del atleta (piernas con muelles, torso como péndulo invertido) y ragdoll Verlet.
- `src/game/`: pruebas, IA, carreras y saltos por turnos.
- `src/render/`: estadio, atletas, efectos y podio (Three.js).
- `server/server.js`: servidor HTTP + WebSocket sin dependencias, con salas (públicas, privadas y ocultas).
- `npm run dev`: recompila al guardar. `npm run sim`: simula las pruebas con la IA sin gráficos (para ajustar la física).
