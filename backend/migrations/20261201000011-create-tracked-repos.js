'use strict';

/**
 * Adds dedicated `TrackedRepos` and `TrackedReleases` tables for programmatic
 * `owner/repo` release tracking independent of GitHub stars (`Repos`).
 *
 * Keeping tracked software separate from `Repos` guarantees star syncs and
 * unfollow pruning never alter or delete tracked records, and programmatic
 * registrations never require or pollute GitHub stars.
 */
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('TrackedRepos', {
      id: {
        allowNull: false,
        autoIncrement: true,
        primaryKey: true,
        type: Sequelize.INTEGER
      },
      repo: {
        type: Sequelize.STRING,
        allowNull: false,
        unique: true,
        comment: 'Normalized lowercase owner/repo slug'
      },
      owner: {
        type: Sequelize.STRING,
        allowNull: false
      },
      name: {
        type: Sequelize.STRING,
        allowNull: false
      },
      currently_used_version: {
        type: Sequelize.STRING,
        allowNull: true
      },
      source: {
        type: Sequelize.STRING,
        allowNull: true
      },
      notes: {
        type: Sequelize.TEXT,
        allowNull: true
      },
      tags: {
        type: Sequelize.ARRAY(Sequelize.STRING),
        allowNull: false,
        defaultValue: []
      },
      description: {
        type: Sequelize.TEXT,
        allowNull: true
      },
      language: {
        type: Sequelize.STRING,
        allowNull: true
      },
      stargazers_count: {
        type: Sequelize.INTEGER,
        allowNull: true
      },
      forks_count: {
        type: Sequelize.INTEGER,
        allowNull: true
      },
      topics: {
        type: Sequelize.ARRAY(Sequelize.STRING),
        allowNull: false,
        defaultValue: []
      },
      has_releases: {
        type: Sequelize.BOOLEAN,
        allowNull: false,
        defaultValue: false
      },
      releases_last_fetched: {
        type: Sequelize.DATE,
        allowNull: true
      },
      releases_fetch_error: {
        type: Sequelize.TEXT,
        allowNull: true
      },
      createdAt: {
        allowNull: false,
        type: Sequelize.DATE
      },
      updatedAt: {
        allowNull: false,
        type: Sequelize.DATE
      }
    });

    await queryInterface.addIndex('TrackedRepos', ['releases_last_fetched'], {
      name: 'tracked_repos_releases_last_fetched_idx'
    });

    await queryInterface.createTable('TrackedReleases', {
      id: {
        allowNull: false,
        autoIncrement: true,
        primaryKey: true,
        type: Sequelize.INTEGER
      },
      tracked_repo_id: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: {
          model: 'TrackedRepos',
          key: 'id'
        },
        onUpdate: 'CASCADE',
        onDelete: 'CASCADE'
      },
      github_release_id: {
        type: Sequelize.STRING,
        allowNull: false
      },
      tag_name: {
        type: Sequelize.STRING,
        allowNull: false
      },
      name: {
        type: Sequelize.STRING,
        allowNull: true
      },
      body: {
        type: Sequelize.TEXT,
        allowNull: true
      },
      html_url: {
        type: Sequelize.STRING,
        allowNull: true
      },
      published_at: {
        type: Sequelize.DATE,
        allowNull: true
      },
      is_prerelease: {
        type: Sequelize.BOOLEAN,
        allowNull: false,
        defaultValue: false
      },
      is_draft: {
        type: Sequelize.BOOLEAN,
        allowNull: false,
        defaultValue: false
      },
      createdAt: {
        allowNull: false,
        type: Sequelize.DATE
      },
      updatedAt: {
        allowNull: false,
        type: Sequelize.DATE
      }
    });

    await queryInterface.addIndex('TrackedReleases', ['tracked_repo_id', 'github_release_id'], {
      unique: true,
      name: 'tracked_releases_repo_github_id_unique'
    });

    await queryInterface.addIndex('TrackedReleases', ['tracked_repo_id', 'published_at'], {
      name: 'tracked_releases_repo_published_at_idx'
    });
  },

  down: async (queryInterface) => {
    await queryInterface.dropTable('TrackedReleases');
    await queryInterface.dropTable('TrackedRepos');
  }
};
