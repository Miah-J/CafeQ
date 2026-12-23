import type { INestApplication } from '@nestjs/common';
import {
  DocumentBuilder,
  type OpenAPIObject,
  SwaggerModule,
} from '@nestjs/swagger';

const GROUPS: Array<[name: string, description: string]> = [
  ['Auth', 'Sign-up, sign-in, passwords and staff accounts'],
  ['Menus', "The day's menu, its dishes and their photos"],
  ['Orders', 'Online orders and counter sales'],
  ['Payments', 'M-Pesa, the wallet and payment history'],
  ['Collection', 'Finding an order by its code and handing it over'],
  ['Kitchen', 'What to cook and how much is left'],
  ['Refund', 'Refunds of paid dishes that nobody collected'],
  ['Loyalty', 'Points and their history'],
  ['Analytics', 'Reports, order records and the academic calendar'],
  ['Health', 'Checks for a load balancer or container platform'],
];

/** Serves the page at /docs and the document at /docs-json. */
export function setUpApiDocs(app: INestApplication): void {
  const config = new DocumentBuilder()
    .setTitle('CafeQ API')
    .setDescription(
      'Routes with a padlock need a token from POST /auth/login. Press Authorize and paste it. ' +
        'Roles are listed on the routes that are not open to everyone who is signed in.',
    )
    .addBearerAuth();
  GROUPS.forEach(([name, description]) => config.addTag(name, description));

  const document = SwaggerModule.createDocument(app, config.build());
  describeRoles(document);
  SwaggerModule.setup('docs', app, document, {
    customSiteTitle: 'CafeQ API',
    swaggerOptions: { docExpansion: 'none' },
  });
}

/** Swagger UI does not show extensions, so roles go in the text as well. */
function describeRoles(document: OpenAPIObject): void {
  for (const path of Object.values(document.paths)) {
    for (const operation of Object.values(path) as object[]) {
      const { 'x-roles': roles, description } = operation as {
        'x-roles'?: string[];
        description?: string;
      };
      if (!roles) continue;
      const line = `Roles: ${roles.join(', ')}`;
      Object.assign(operation, {
        description: description ? `${description}\n\n${line}` : line,
      });
    }
  }
}
