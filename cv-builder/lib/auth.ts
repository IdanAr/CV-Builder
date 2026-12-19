import NextAuth from 'next-auth'
import { MongoDBAdapter } from '@auth/mongodb-adapter'
import getMongoClient from '@/lib/mongodb'
import { authConfig } from '@/auth.config'

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  // A function, not a promise: the adapter calls it per operation, so a
  // database that was unreachable earlier is retried on the next sign-in.
  adapter: MongoDBAdapter(getMongoClient),
  callbacks: {
    ...authConfig.callbacks,
    session({ session, token }) {
      if (token.sub) session.user.id = token.sub
      return session
    },
  },
})
