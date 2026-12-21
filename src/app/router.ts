import { createRouter, createWebHistory } from 'vue-router'
import HomePage from '@/features/home/HomePage.vue'
import PartyRoomPage from '@/features/party/PartyRoomPage.vue'
import UserProfilePage from '@/features/profile/UserProfilePage.vue'
import AdminDbPage from '@/features/admin/AdminDbPage.vue'

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    {
      path: '/',
      name: 'home',
      component: HomePage,
    },
    {
      path: '/p/:code',
      name: 'party-room',
      component: PartyRoomPage,
    },
    {
      path: '/u/:login',
      name: 'user-profile',
      component: UserProfilePage,
    },
    {
      path: '/admin',
      name: 'admin-db',
      component: AdminDbPage,
    },
    {
      path: '/:pathMatch(.*)*',
      redirect: '/',
    },
  ],
})
