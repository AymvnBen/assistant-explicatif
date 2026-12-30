# Assistant explicatif

Un assistant de révision qui répond à partir de tes propres cours et montre la page d'où vient chaque information.

**[Essayer la démo](https://aymvnben.github.io/assistant-explicatif/)** (sans compte, sans clé, rien n'est envoyé)

![Une réponse avec ses citations, et la page citée ouverte à côté](capture.png)

## Ce qu'il fait

- Lit les PDF, scans, photos, fichiers Word, PowerPoint, Excel, LibreOffice, EPUB et texte.
- Retrouve les passages qui parlent de la question, puis fait rédiger l'explication par Claude, à trois niveaux de détail.
- Cite la page de chaque information. Un clic ouvre la page, avec le passage surligné.
- Crée un quiz à partir du cours, avec une correction expliquée.
- Transforme chaque question ratée en fiche à revoir après 1, 3, 7, 14 puis 30 jours.

## Démo et version complète

La rédaction par l'IA passe par Claude. Elle fonctionne seulement quand la page est ouverte comme artefact dans claude.ai, avec le compte de la personne qui l'utilise. La démo en ligne n'a donc pas d'IA.

| | Démo en ligne | Dans Claude |
|---|---|---|
| Lecture des documents et des scans | oui | oui |
| Recherche et passages surlignés | oui | oui |
| Fiches de révision | oui | oui |
| Réponses rédigées | deux exemples écrits à l'avance | oui |
| Quiz | un exemple de 7 questions | sur ses propres cours |

## Comment ça marche

C'est un RAG (génération augmentée par la recherche) :

1. **Découper.** Le texte est coupé en morceaux d'environ 1 000 caractères, avec un léger chevauchement. Un morceau reste toujours sur une seule page, pour que la citation soit exacte.
2. **Chercher.** Les morceaux sont classés avec BM25, une recherche par mots-clés. Dans Claude, des synonymes de la question sont ajoutés avant la recherche.
3. **Répondre.** Claude reçoit les 8 meilleurs passages, numérotés, et doit citer leur numéro. C'est le programme qui remplace le numéro par la page : le modèle ne peut pas inventer un numéro de page.

## Limites

- La recherche compare des mots, pas le sens : elle peut rater un passage. Des embeddings seraient l'amélioration suivante.
- Une page citée ne prouve pas que l'explication est juste. Il faut pouvoir l'ouvrir et vérifier.
- Les tableaux et les schémas des PDF sont souvent mal extraits.
- La qualité de la recherche n'a pas encore été mesurée sur un jeu de questions.

## Vie privée

Les documents restent dans le navigateur, y compris pendant la lecture des scans. Dans la démo, rien n'est envoyé. Dans Claude, seuls des extraits des documents, leur titre, la question et les derniers échanges sont transmis au modèle, et les fiches sont enregistrées avec l'artefact.

## Le code

HTML, CSS et JavaScript, sans framework ni étape de construction.

| Fichier | Rôle |
|---|---|
| `index.html` | Interface, découpage, recherche BM25, réponses, quiz et fiches |
| `lecteurs.js` | Lecture des différents formats et reconnaissance de texte |
| `mouvement.js` | Animations |
| `demo.js` | Exemples écrits à l'avance pour la démo |

Pour l'essayer sur un ordinateur : `python3 -m http.server`, puis ouvrir `http://localhost:8000`.

## Composants utilisés

- [pdf.js](https://github.com/mozilla/pdf.js) 3.11.174, Mozilla, licence Apache 2.0 (`pdf.*.js`)
- [Tesseract.js](https://github.com/naptha/tesseract.js) et ses données de langue, licence Apache 2.0 (`tesseract*.js`, `fra.json`, `eng.json`)
- Style inspiré de apple-design-skill (Peilin Wu, licence MIT) et du skill apple-design d'Emil Kowalski

Le texte de la licence Apache 2.0 est dans `LICENCE-APACHE-2.0.txt`.
