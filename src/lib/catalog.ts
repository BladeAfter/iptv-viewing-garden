import orbit from '@/assets/orbit.asset.json';
import neon from '@/assets/neon.asset.json';
import wild from '@/assets/wild.asset.json';
import riviera from '@/assets/riviera.asset.json';

export const titles = [
  { id: 'orbit', title: 'Beyond the Orbit', category: 'movies', genre: ['Ficção científica', 'Sci-fi'], year: '2026', duration: '2h 08min', rating: '12', image: orbit.url, subtitle: 'BEYOND THE', display: 'ORBIT', description: ['Uma jornada além do conhecido. Uma exploradora cruza os limites do sistema solar em busca de um sinal que pode mudar tudo.', 'A journey beyond the known. An explorer crosses the edge of the solar system in search of a signal that could change everything.'] },
  { id: 'neon', title: 'Neon District', category: 'series', genre: ['Suspense', 'Thriller'], year: '2026', duration: '8 episódios', rating: '16', image: neon.url, subtitle: 'A CITY OF SECRETS', display: 'NEON DISTRICT', description: ['Sob as luzes de uma cidade que nunca dorme, uma investigadora descobre que cada segredo tem um preço.', 'Under the lights of a city that never sleeps, an investigator discovers that every secret has a price.'] },
  { id: 'wild', title: 'Wild Earth', category: 'documentary', genre: ['Natureza', 'Nature'], year: '2025', duration: '52min', rating: 'L', image: wild.url, subtitle: 'OUR PLANET. UNTAMED.', display: 'WILD EARTH', description: ['Uma viagem pelos lugares mais remotos da Terra e pelas histórias extraordinárias de quem os habita.', 'A journey through the most remote places on Earth and the extraordinary stories of those who inhabit them.'] },
  { id: 'riviera', title: 'The Riviera Run', category: 'movies', genre: ['Aventura', 'Adventure'], year: '2025', duration: '1h 46min', rating: '10', image: riviera.url, subtitle: 'ONE SUMMER. NO LIMITS.', display: 'RIVIERA RUN', description: ['Uma estrada, um carro clássico e um verão inesquecível. A próxima curva pode ser o começo de uma nova vida.', 'One road, one classic car, one unforgettable summer. The next turn could be the beginning of a new life.'] },
];
export type CatalogTitle = typeof titles[number];
export function filterTitles(category: string, query: string) {
  const normalized = query.trim().toLocaleLowerCase();
  return titles.filter(title => (category === 'all' || title.category === category) && title.title.toLocaleLowerCase().includes(normalized));
}
