import { defineRule } from '@oxlint/plugins'
import { createLazyLoader } from '../design-system/loader'
import { splitClassesWithSeparators } from '../utils/class-splitter'
import { createExtractorVisitors, type ClassLocation } from '../utils/extractors'
import { DS_UNAVAILABLE_MESSAGE, reportFatalDsError, safeGetDS } from '../utils/fatal'
import { ruleDocs } from '../utils/rule-docs'
import { SETTINGS_MESSAGE } from '../utils/settings-check'

export const usedBlocklistedClass = defineRule({
  meta: {
    type: 'problem',
    docs: ruleDocs('used-blocklisted-class', {
      description: 'Disallow classes blocked by `@source not` in the Tailwind CSS entry point',
      category: 'design-system',
      recommended: 'warn',
      designSystem: 'required',
    }),
    schema: [
      {
        type: 'object',
        properties: {
          entryPoint: { type: 'string' },
        },
        additionalProperties: false,
      },
    ],
    defaultOptions: [{}],
    messages: {
      ...SETTINGS_MESSAGE,
      blocklisted: '"{{className}}" will not be generated as it has been blocklisted.',
      ...DS_UNAVAILABLE_MESSAGE,
    },
  },
  createOnce(context) {
    const getDS = createLazyLoader(context)

    function check(locations: ClassLocation[]) {
      if (locations.length === 0) return
      const ds = safeGetDS(getDS, context, locations[0].node)
      if (!ds) return

      try {
        for (const loc of locations) {
          const classes = splitClassesWithSeparators(loc.value).classes
          for (const cls of classes) {
            if (!ds.cache.isBlocklisted(cls)) continue
            context.report({
              node: loc.node,
              messageId: 'blocklisted',
              data: { className: cls },
            })
          }
        }
      } catch (error) {
        if (reportFatalDsError(context, error, locations[0].node)) return
        throw error
      }
    }

    return createExtractorVisitors(context, check)
  },
})
