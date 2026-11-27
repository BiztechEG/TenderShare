import type { BotConfig, Context } from 'grammy';

/** Made up for the tests: the shape of a BotFather token, not a real one */
export const TOKEN = `123456789:${'T'.repeat(35)}`;

/** The bot's own details, so grammY does not ask Telegram for them */
export const BOT_INFO = {
  id: 123456789,
  is_bot: true,
  first_name: 'TenderShare',
  username: 'tendershare_test_bot',
  can_join_groups: false,
  can_read_all_group_messages: false,
  supports_inline_queries: false,
  can_connect_to_business: false,
  has_main_web_app: false,
} as unknown as NonNullable<BotConfig<Context>['botInfo']>;
