# Caderno — caderno de anotações para S Pen

App Android de **caderno de verdade para escrever à mão com a S Pen**: folhas pautadas de escola, páginas
infinitas e busca pelo que foi escrito à mão (reconhecimento de escrita no próprio aparelho).

## Recursos

- **Abre direto na última anotação**, no ponto onde você parou — sem precisar salvar (tudo é salvo sozinho).
- **Páginas infinitas**: ao chegar na última página, outra em branco aparece.
- **Papéis**: pautado de escola (linhas azuis, margem vermelha dupla, cabeçalho de data, furos de fichário),
  quadriculado, pontilhado, liso, caligrafia e partitura; cores de papel (branco, creme, amarelo, verde, escuro).
- **Ferramentas** no estilo do Samsung Notes: caneta-tinteiro, esferográfica, lápis, pincel, caligráfica e
  marca-texto; espessura, 16 cores + seletor de cor + cores recentes; borracha por traço ou por área
  (o botão da S Pen vira borracha); laço para mover, redimensionar, recolorir, duplicar, apagar ou converter
  em texto; caixas de texto; correção de formas (segure no fim do traço: linha, elipse, retângulo, triângulo).
- **Só a caneta desenha**: com rejeição de palma; dedos movem e dão zoom (pinça). Dois dedos = desfazer,
  três dedos = refazer.
- **Busca na escrita à mão**: o texto manuscrito é reconhecido com o ML Kit Digital Ink Recognition
  (modelo moderno, roda offline depois de baixado uma vez) e indexado; a busca ignora acentos e tolera erros.
- **Vários cadernos** com capas coloridas; exportar página em PNG, compartilhar, exportar caderno em PDF.

## Estrutura

Projeto Android (Gradle). A interface é web (`app/src/main/assets/web`) dentro de uma casca nativa
(`app/src/main/java`), que oferece arquivos, compartilhamento, PDF e o reconhecimento de escrita (ML Kit).

## Compilar

Abra a pasta no Android Studio (ou use Gradle 8.13 + Android Gradle Plugin 8.7) e rode `assembleRelease`
ou `assembleDebug`. Para assinar a versão de lançamento, crie `assinatura.properties` (não versionado) com
`storeFile`, `storePassword`, `keyAlias` e `keyPassword`.

Copyright (c) 2026 Pedro. Todos os direitos reservados.

---

**English:** a school-style notebook for the S Pen: endless pages, reopens on your last note, Samsung Notes–like
tools, palm rejection, and search inside your handwriting (on-device ML Kit Digital Ink Recognition).
