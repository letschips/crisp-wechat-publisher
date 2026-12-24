import juice from 'juice';

/** 单独成模块，供 juice-inliner 在第一次排版时才加载（juice、cheerio、parse5 约 400 KB）。 */
export { juice };
